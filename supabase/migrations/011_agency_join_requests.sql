BEGIN;

CREATE TABLE public.agency_join_codes (
    agency_id UUID PRIMARY KEY REFERENCES public.agencies(id) ON DELETE CASCADE,
    code TEXT NOT NULL UNIQUE CHECK (code ~ '^[0-9A-F]{16}$')
);

CREATE FUNCTION public.create_agency_join_code()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    INSERT INTO public.agency_join_codes (agency_id, code)
    VALUES (NEW.id, upper(left(replace(gen_random_uuid()::TEXT, '-', ''), 12) ||
                         left(replace(gen_random_uuid()::TEXT, '-', ''), 4)));
    RETURN NEW;
END;
$$;

CREATE TRIGGER agency_create_join_code AFTER INSERT ON public.agencies
    FOR EACH ROW EXECUTE FUNCTION public.create_agency_join_code();

INSERT INTO public.agency_join_codes (agency_id, code)
SELECT id, upper(left(replace(gen_random_uuid()::TEXT, '-', ''), 12) ||
                 left(replace(gen_random_uuid()::TEXT, '-', ''), 4)) FROM public.agencies;

CREATE TABLE public.agency_join_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agency_id UUID NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_at TIMESTAMPTZ,
    reviewed_by UUID,
    UNIQUE (agency_id, user_id),
    FOREIGN KEY (agency_id, reviewed_by) REFERENCES public.agency_memberships(agency_id, user_id)
);

CREATE INDEX agency_join_requests_pending_idx ON public.agency_join_requests (agency_id, requested_at, id)
    WHERE status = 'pending';
CREATE INDEX agency_join_requests_user_idx ON public.agency_join_requests (user_id, requested_at DESC);

CREATE TABLE public.agency_owner_registrations (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    agency_id UUID NOT NULL UNIQUE REFERENCES public.agencies(id) ON DELETE CASCADE
);

ALTER TABLE public.agency_join_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_join_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_owner_registrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agency_join_codes, public.agency_join_requests, public.agency_owner_registrations
    FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.complete_agency_owner_registration(p_slug TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    actor UUID := auth.uid();
    agency_name TEXT;
    agency_slug TEXT;
    agency JSONB;
BEGIN
    SELECT nullif(btrim(u.raw_user_meta_data->>'agency_owner_name'), '') INTO agency_name
    FROM auth.users u WHERE u.id = actor AND u.email_confirmed_at IS NOT NULL;
    IF agency_name IS NULL THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Owner registration unavailable'; END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(actor::TEXT, 0));
    SELECT a.slug INTO agency_slug FROM public.agency_owner_registrations r
    JOIN public.agencies a ON a.id = r.agency_id WHERE r.user_id = actor;
    IF FOUND THEN RETURN agency_slug; END IF;

    agency := public.create_agency(agency_name, p_slug);
    INSERT INTO public.agency_owner_registrations (user_id, agency_id) VALUES (actor, (agency->>'id')::UUID);
    RETURN agency->>'slug';
END;
$$;

CREATE FUNCTION public.agency_code_is_valid(p_code TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.agency_join_codes c WHERE c.code = upper(translate(p_code, '- ', ''))
    );
$$;

CREATE FUNCTION public.request_agency_access(p_code TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    actor UUID := auth.uid();
    agency UUID;
    request_status TEXT;
BEGIN
    PERFORM 1 FROM auth.users u WHERE u.id = actor AND u.email_confirmed_at IS NOT NULL FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Verify your email first'; END IF;

    SELECT c.agency_id INTO agency FROM public.agency_join_codes c
    WHERE c.code = upper(translate(p_code, '- ', ''));

    IF agency IS NULL THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Agency code not found'; END IF;

    IF EXISTS (SELECT 1 FROM public.agency_memberships m WHERE m.agency_id = agency AND m.user_id = actor) THEN
        RETURN 'existing';
    END IF;

    INSERT INTO public.agency_join_requests (agency_id, user_id)
    VALUES (agency, actor)
    ON CONFLICT (agency_id, user_id) DO NOTHING;

    SELECT r.status INTO STRICT request_status
    FROM public.agency_join_requests r WHERE r.agency_id = agency AND r.user_id = actor;
    RETURN request_status;
END;
$$;

CREATE FUNCTION public.my_agency_join_requests()
RETURNS TABLE (agency_name TEXT, status TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT a.name, r.status FROM public.agency_join_requests r
    JOIN public.agencies a ON a.id = r.agency_id
    WHERE r.user_id = (SELECT auth.uid()) AND r.status IN ('pending', 'declined')
    ORDER BY r.requested_at DESC
    LIMIT 25;
$$;

CREATE FUNCTION public.agency_join_code(p_agency UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT c.code FROM public.agency_join_codes c JOIN public.agency_memberships m ON m.agency_id = c.agency_id
    WHERE c.agency_id = p_agency AND m.user_id = (SELECT auth.uid()) AND m.role = 'admin' AND m.status = 'active';
$$;

CREATE FUNCTION public.agency_pending_requests(p_agency UUID)
RETURNS TABLE (id UUID, email TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT r.id, u.email::TEXT FROM public.agency_join_requests r JOIN auth.users u ON u.id = r.user_id
    WHERE r.agency_id = p_agency AND r.status = 'pending' AND EXISTS (
        SELECT 1 FROM public.agency_memberships m
        WHERE m.agency_id = p_agency AND m.user_id = (SELECT auth.uid()) AND m.role = 'admin' AND m.status = 'active'
    )
    ORDER BY r.requested_at, r.id
    LIMIT 50;
$$;

CREATE FUNCTION public.review_agency_join_request(p_agency UUID, p_request UUID, p_approve BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    actor UUID := public.require_agency_role(p_agency, true);
    applicant UUID;
BEGIN
    IF p_approve IS NULL THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Decision required'; END IF;

    SELECT r.user_id INTO applicant FROM public.agency_join_requests r
    WHERE r.agency_id = p_agency AND r.id = p_request AND r.status = 'pending' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Request already reviewed'; END IF;

    IF p_approve THEN
        INSERT INTO public.agency_memberships (agency_id, user_id, role)
        VALUES (p_agency, applicant, 'sales_rep') ON CONFLICT (agency_id, user_id) DO NOTHING;
        IF NOT FOUND AND NOT EXISTS (
            SELECT 1 FROM public.agency_memberships m WHERE m.agency_id = p_agency
                AND m.user_id = applicant AND m.status = 'active'
        ) THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Restore this member from the team list'; END IF;
    END IF;

    UPDATE public.agency_join_requests SET
        status = CASE WHEN p_approve THEN 'approved' ELSE 'declined' END,
        reviewed_by = actor, reviewed_at = now()
    WHERE id = p_request;
END;
$$;

REVOKE ALL ON FUNCTION public.create_agency_join_code(), public.agency_code_is_valid(TEXT),
    public.complete_agency_owner_registration(TEXT),
    public.request_agency_access(TEXT), public.my_agency_join_requests(), public.agency_join_code(UUID),
    public.agency_pending_requests(UUID), public.review_agency_join_request(UUID, UUID, BOOLEAN)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agency_code_is_valid(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_agency_access(TEXT), public.my_agency_join_requests(), public.agency_join_code(UUID),
    public.agency_pending_requests(UUID), public.review_agency_join_request(UUID, UUID, BOOLEAN),
    public.complete_agency_owner_registration(TEXT) TO authenticated;

-- The browser now uses approval for every new salesperson.
REVOKE EXECUTE ON FUNCTION public.invite_agency_sales_rep(UUID, TEXT), public.accept_agency_invitation(UUID),
    public.agency_invitation_matches(UUID, TEXT) FROM anon, authenticated;

COMMIT;
