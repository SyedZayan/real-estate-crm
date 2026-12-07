-- Run against a disposable project after applying migration 009.
BEGIN;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
    ('69000000-0000-4000-8000-000000000001', 'owner@example.test', now()),
    ('69000000-0000-4000-8000-000000000002', 'rep@example.test', now());

INSERT INTO public.agencies (id, name, slug) VALUES
    ('69000000-0000-4000-8000-000000000010', 'Team Test', 'team-test');
INSERT INTO public.agency_memberships (agency_id, user_id, role) VALUES
    ('69000000-0000-4000-8000-000000000010', '69000000-0000-4000-8000-000000000001', 'admin');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000001';
DO $$
BEGIN
    PERFORM set_config('test.invitation', public.invite_agency_sales_rep(
        '69000000-0000-4000-8000-000000000010', 'rep@example.test')::TEXT, true);
END;
$$;

RESET ROLE;
SET LOCAL ROLE anon;
DO $$
DECLARE code UUID := current_setting('test.invitation')::UUID;
BEGIN
    IF public.agency_invitation_matches(code, 'wrong@example.test')
       OR NOT public.agency_invitation_matches(code, 'Rep@Example.Test') THEN
        RAISE EXCEPTION 'Invitation check failed to bind the signup to the invited email';
    END IF;
END;
$$;

RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000002';
SELECT public.accept_agency_invitation(current_setting('test.invitation')::UUID);
DO $$
DECLARE agency CONSTANT UUID := '69000000-0000-4000-8000-000000000010';
BEGIN
    IF public.agency_invitation_matches(current_setting('test.invitation')::UUID, 'rep@example.test')
       OR EXISTS (SELECT 1 FROM public.agency_team_members(agency)) THEN
        RAISE EXCEPTION 'Used invitation still matches or a rep can read the team directory';
    END IF;

    BEGIN
        PERFORM public.set_agency_sales_access(agency, '69000000-0000-4000-8000-000000000002', false);
        RAISE EXCEPTION 'Sales representative can change team access';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000001';
DO $$
DECLARE agency CONSTANT UUID := '69000000-0000-4000-8000-000000000010';
BEGIN
    BEGIN
        PERFORM public.set_agency_sales_access(agency, '69000000-0000-4000-8000-000000000001', false);
        RAISE EXCEPTION 'Administrator can be removed by the salesperson control';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    PERFORM public.set_agency_sales_access(agency, '69000000-0000-4000-8000-000000000002', false);
    IF NOT EXISTS (SELECT 1 FROM public.agency_team_members(agency)
                   WHERE email = 'rep@example.test' AND status = 'revoked') THEN
        RAISE EXCEPTION 'Administrator cannot see revoked team membership';
    END IF;
END;
$$;

SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000002';
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.agencies WHERE slug = 'team-test') THEN
        RAISE EXCEPTION 'Revoked salesperson still has agency access';
    END IF;
END;
$$;

SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000001';
SELECT public.set_agency_sales_access('69000000-0000-4000-8000-000000000010',
    '69000000-0000-4000-8000-000000000002', true);

SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000002';
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.agencies WHERE slug = 'team-test') THEN
        RAISE EXCEPTION 'Restored salesperson still lacks agency access';
    END IF;
END;
$$;

ROLLBACK;
