-- Run with psql against a disposable database after applying the migrations.
BEGIN;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
    ('65000000-0000-4000-8000-000000000001', 'admin@example.test', now()),
    ('65000000-0000-4000-8000-000000000002', 'rep@example.test', now()),
    ('65000000-0000-4000-8000-000000000003', 'unverified@example.test', NULL);

INSERT INTO public.agencies (id, name, slug) VALUES
    ('65000000-0000-4000-8000-000000000010', 'Invite Test Agency', 'invite-test'),
    ('65000000-0000-4000-8000-000000000011', 'Other Agency', 'invite-test-other');
INSERT INTO public.agency_memberships (agency_id, user_id, role) VALUES
    ('65000000-0000-4000-8000-000000000010', '65000000-0000-4000-8000-000000000001', 'admin');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '65000000-0000-4000-8000-000000000001';
DO $$
BEGIN
    PERFORM set_config('test.rep_code', public.invite_agency_sales_rep(
        '65000000-0000-4000-8000-000000000010', ' Rep@Example.Test ')::TEXT, true);
    PERFORM set_config('test.unverified_code', public.invite_agency_sales_rep(
        '65000000-0000-4000-8000-000000000010', 'unverified@example.test')::TEXT, true);
    PERFORM set_config('test.expired_code', public.invite_agency_sales_rep(
        '65000000-0000-4000-8000-000000000010', 'rep@example.test')::TEXT, true);
    BEGIN
        PERFORM public.invite_agency_sales_rep('65000000-0000-4000-8000-000000000011', 'rep@example.test');
        RAISE EXCEPTION 'Admin could invite into a different agency';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM 1 FROM public.agency_invitations;
        RAISE EXCEPTION 'Admin could read the invitation table directly';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM public.accept_agency_invitation(current_setting('test.rep_code')::UUID);
        RAISE EXCEPTION 'A different email could accept the invitation';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

RESET ROLE;
UPDATE public.agency_invitations SET expires_at = now() - INTERVAL '1 day'
WHERE token_digest = sha256(convert_to(current_setting('test.expired_code'), 'UTF8'));

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '65000000-0000-4000-8000-000000000003';
DO $$
BEGIN
    BEGIN
        PERFORM public.accept_agency_invitation(current_setting('test.unverified_code')::UUID);
        RAISE EXCEPTION 'Unverified recipient could accept the invitation';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claim.sub = '65000000-0000-4000-8000-000000000002';
DO $$
BEGIN
    BEGIN
        PERFORM public.accept_agency_invitation(current_setting('test.expired_code')::UUID);
        RAISE EXCEPTION 'Expired invitation was accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    IF public.accept_agency_invitation(current_setting('test.rep_code')::UUID) IS DISTINCT FROM 'invite-test' THEN
        RAISE EXCEPTION 'Invitation returned the wrong workspace';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.agency_memberships
                   WHERE agency_id = '65000000-0000-4000-8000-000000000010' AND role = 'sales_rep') THEN
        RAISE EXCEPTION 'Invitation did not create a sales membership';
    END IF;

    BEGIN
        PERFORM public.accept_agency_invitation(current_setting('test.rep_code')::UUID);
        RAISE EXCEPTION 'The same code could be redeemed twice';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM public.invite_agency_sales_rep('65000000-0000-4000-8000-000000000010', 'other@example.test');
        RAISE EXCEPTION 'Salesperson could invite another user';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

ROLLBACK;
