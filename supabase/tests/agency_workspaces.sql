-- Run against a disposable database after applying the migrations.
BEGIN;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
    ('64000000-0000-4000-8000-000000000001', 'owner-a@example.test', now()),
    ('64000000-0000-4000-8000-000000000002', 'owner-b@example.test', now()),
    ('64000000-0000-4000-8000-000000000003', 'pending@example.test', NULL);

SET LOCAL ROLE anon;
DO $$
BEGIN
    BEGIN
        PERFORM public.create_agency('Attempt', 'workspace-test-anon');
        RAISE EXCEPTION 'Anonymous caller could create an agency';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '64000000-0000-4000-8000-000000000001';
DO $$
DECLARE
    agency JSONB := public.create_agency('Test Agency A', 'workspace-test-a');
BEGIN
    IF agency->>'id' IS NULL OR agency->>'name' IS DISTINCT FROM 'Test Agency A'
       OR agency->>'slug' IS DISTINCT FROM 'workspace-test-a' THEN
        RAISE EXCEPTION 'Agency provisioning returned an unexpected response';
    END IF;
END;
$$;

SET LOCAL request.jwt.claim.sub = '64000000-0000-4000-8000-000000000002';
SELECT public.create_agency('Test Agency B', 'workspace-test-b');

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.agencies WHERE slug = 'workspace-test-b')
       OR EXISTS (SELECT 1 FROM public.agencies WHERE slug = 'workspace-test-a') THEN
        RAISE EXCEPTION 'Agency visibility is not scoped to the membership';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.agency_memberships WHERE role = 'admin')
       OR EXISTS (SELECT 1 FROM public.agency_memberships
                  WHERE user_id = '64000000-0000-4000-8000-000000000001') THEN
        RAISE EXCEPTION 'Initial admin membership was not isolated';
    END IF;

    BEGIN
        UPDATE public.agency_memberships SET role = 'sales_rep';
        RAISE EXCEPTION 'A caller could write its membership directly';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        PERFORM public.create_agency('Duplicate Agency', 'workspace-test-a');
        RAISE EXCEPTION 'Duplicate workspace slug was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claim.sub = '64000000-0000-4000-8000-000000000003';
DO $$
BEGIN
    BEGIN
        PERFORM public.create_agency('Attempt', 'workspace-test-unverified');
        RAISE EXCEPTION 'Unverified caller could create an agency';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

RESET ROLE;
UPDATE public.agency_memberships SET status = 'revoked'
WHERE user_id = '64000000-0000-4000-8000-000000000002';

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '64000000-0000-4000-8000-000000000002';
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.agencies WHERE slug = 'workspace-test-b') THEN
        RAISE EXCEPTION 'Revoked membership retained workspace visibility';
    END IF;
END;
$$;

ROLLBACK;
