BEGIN;

CREATE TABLE public.agency_invitations (
    token_digest BYTEA PRIMARY KEY,
    agency_id UUID NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    invited_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '7 days'),
    accepted_at TIMESTAMPTZ,
    accepted_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT
);

CREATE INDEX agency_invitations_agency_idx ON public.agency_invitations (agency_id);
ALTER TABLE public.agency_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agency_invitations FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.invite_agency_sales_rep(p_agency_id UUID, p_email TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    actor UUID := auth.uid();
    recipient TEXT := lower(btrim(p_email));
    token UUID := gen_random_uuid();
BEGIN
    PERFORM 1 FROM public.agency_memberships AS member
    WHERE member.agency_id = p_agency_id AND member.user_id = actor
      AND member.role = 'admin' AND member.status = 'active'
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Agency administrator access is required';
    END IF;

    IF recipient IS NULL OR char_length(recipient) > 254
       OR recipient !~ '^[^@[:space:]]+@[^@[:space:]]+$' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A valid email is required';
    END IF;

    INSERT INTO public.agency_invitations (token_digest, agency_id, email, invited_by)
    VALUES (sha256(convert_to(token::TEXT, 'UTF8')), p_agency_id, recipient, actor);

    RETURN token;
END;
$$;

CREATE FUNCTION public.accept_agency_invitation(p_token UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    actor UUID := auth.uid();
    verified_email TEXT;
    invitation public.agency_invitations;
    workspace_slug TEXT;
BEGIN
    SELECT lower(btrim(email)) INTO verified_email FROM auth.users
    WHERE id = actor AND email_confirmed_at IS NOT NULL
    FOR SHARE;

    SELECT * INTO invitation FROM public.agency_invitations
    WHERE token_digest = sha256(convert_to(p_token::TEXT, 'UTF8'))
      AND email = verified_email AND accepted_at IS NULL AND expires_at > now()
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Invitation is unavailable';
    END IF;

    PERFORM 1 FROM public.agency_memberships AS member
    WHERE member.agency_id = invitation.agency_id AND member.user_id = invitation.invited_by
      AND member.role = 'admin' AND member.status = 'active'
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Invitation is unavailable';
    END IF;

    INSERT INTO public.agency_memberships (agency_id, user_id, role)
    VALUES (invitation.agency_id, actor, 'sales_rep')
    ON CONFLICT (agency_id, user_id) DO NOTHING;

    PERFORM 1 FROM public.agency_memberships AS member
    WHERE member.agency_id = invitation.agency_id AND member.user_id = actor
      AND member.status = 'active'
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Invitation is unavailable';
    END IF;

    UPDATE public.agency_invitations SET accepted_at = now(), accepted_by = actor
    WHERE token_digest = invitation.token_digest;

    SELECT slug INTO STRICT workspace_slug FROM public.agencies WHERE id = invitation.agency_id;
    RETURN workspace_slug;
END;
$$;

REVOKE ALL ON FUNCTION public.invite_agency_sales_rep(UUID, TEXT), public.accept_agency_invitation(UUID)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invite_agency_sales_rep(UUID, TEXT), public.accept_agency_invitation(UUID)
    TO authenticated;

COMMIT;
