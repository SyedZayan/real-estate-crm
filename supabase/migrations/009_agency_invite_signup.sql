BEGIN;

-- Check the code and recipient before an invited salesperson creates an account.
-- Workspace access still requires the separate verified-email redemption step.
CREATE FUNCTION public.agency_invitation_matches(p_token UUID, p_email TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.agency_invitations i
        JOIN public.agency_memberships m ON m.agency_id = i.agency_id AND m.user_id = i.invited_by
        WHERE i.token_digest = sha256(convert_to(p_token::TEXT, 'UTF8'))
          AND i.email = lower(btrim(p_email)) AND i.accepted_at IS NULL AND i.expires_at > now()
          AND m.role = 'admin' AND m.status = 'active'
    );
$$;

REVOKE ALL ON FUNCTION public.agency_invitation_matches(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agency_invitation_matches(UUID, TEXT) TO anon, authenticated;

CREATE FUNCTION public.agency_team_members(p_agency UUID)
RETURNS TABLE (user_id UUID, email TEXT, role TEXT, status TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT m.user_id, u.email::TEXT, m.role, m.status
    FROM public.agency_memberships m JOIN auth.users u ON u.id = m.user_id
    WHERE m.agency_id = p_agency AND EXISTS (
        SELECT 1 FROM public.agency_memberships actor
        WHERE actor.agency_id = p_agency AND actor.user_id = (SELECT auth.uid())
          AND actor.role = 'admin' AND actor.status = 'active'
    )
    ORDER BY u.email, m.user_id;
$$;

CREATE FUNCTION public.set_agency_sales_access(p_agency UUID, p_user UUID, p_active BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.require_agency_role(p_agency, true);
    IF p_active IS NULL THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Access state required'; END IF;

    UPDATE public.agency_memberships SET status = CASE WHEN p_active THEN 'active' ELSE 'revoked' END
    WHERE agency_id = p_agency AND user_id = p_user AND role = 'sales_rep';
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sales representative unavailable'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.agency_team_members(UUID), public.set_agency_sales_access(UUID, UUID, BOOLEAN)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agency_team_members(UUID), public.set_agency_sales_access(UUID, UUID, BOOLEAN)
    TO authenticated;

COMMIT;
