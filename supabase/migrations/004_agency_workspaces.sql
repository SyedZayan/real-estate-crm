BEGIN;

CREATE TABLE public.agencies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
    slug TEXT NOT NULL UNIQUE CHECK (
        char_length(slug) BETWEEN 3 AND 63 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.agency_memberships (
    agency_id UUID NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    role TEXT NOT NULL CHECK (role IN ('admin', 'sales_rep')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (agency_id, user_id)
);

CREATE INDEX agency_memberships_active_user_idx
    ON public.agency_memberships (user_id, agency_id) WHERE status = 'active';

ALTER TABLE public.agencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_memberships ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.agencies, public.agency_memberships FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.agencies, public.agency_memberships TO authenticated;

CREATE POLICY agency_memberships_read_own_active ON public.agency_memberships
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) AND status = 'active');

CREATE POLICY agencies_read_member ON public.agencies
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.agency_memberships AS membership
        WHERE membership.agency_id = agencies.id
          AND membership.user_id = (SELECT auth.uid())
          AND membership.status = 'active'
    ));

-- The agency and its initial administrator are created in one transaction.
CREATE FUNCTION public.create_agency(p_name TEXT, p_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    actor UUID := auth.uid();
    agency public.agencies;
BEGIN
    IF actor IS NULL OR NOT EXISTS (
        SELECT 1 FROM auth.users WHERE id = actor AND email_confirmed_at IS NOT NULL
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'A verified email is required';
    END IF;

    INSERT INTO public.agencies (name, slug)
    VALUES (btrim(p_name), p_slug)
    RETURNING * INTO agency;

    INSERT INTO public.agency_memberships (agency_id, user_id, role)
    VALUES (agency.id, actor, 'admin');

    RETURN jsonb_build_object('id', agency.id, 'name', agency.name, 'slug', agency.slug);
END;
$$;

REVOKE ALL ON FUNCTION public.create_agency(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_agency(TEXT, TEXT) TO authenticated;

COMMIT;
