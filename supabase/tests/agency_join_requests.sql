-- Run after migration 011 on a disposable database.
BEGIN;

INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data) VALUES
    ('ab000000-0000-4000-8000-000000000001', 'owner@example.test', now(), '{"agency_owner_name":"Code Realty"}'),
    ('ab000000-0000-4000-8000-000000000002', 'staff@example.test', now(), '{}'),
    ('ab000000-0000-4000-8000-000000000003', 'unverified@example.test', NULL, '{}'),
    ('ab000000-0000-4000-8000-000000000004', 'other-owner@example.test', now(), '{}'),
    ('ab000000-0000-4000-8000-000000000005', 'declined@example.test', now(), '{}');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'ab000000-0000-4000-8000-000000000001';
DO $$
DECLARE
    slug TEXT := public.complete_agency_owner_registration('code-realty');
    workspace UUID;
BEGIN
    IF slug IS DISTINCT FROM 'code-realty'
       OR public.complete_agency_owner_registration('duplicate-agency') IS DISTINCT FROM 'code-realty' THEN
        RAISE EXCEPTION 'Owner registration did not reuse the original agency';
    END IF;
    SELECT id INTO STRICT workspace FROM public.agencies WHERE agencies.slug = 'code-realty';
    PERFORM set_config('test.agency', workspace::TEXT, true);
    PERFORM set_config('test.code', public.agency_join_code(workspace), true);
END;
$$;

SET LOCAL request.jwt.claim.sub = 'ab000000-0000-4000-8000-000000000003';
DO $$
BEGIN
    BEGIN
        PERFORM public.request_agency_access(current_setting('test.code'));
        RAISE EXCEPTION 'Unverified user could request access';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claim.sub = 'ab000000-0000-4000-8000-000000000002';
DO $$
DECLARE agency UUID := current_setting('test.agency')::UUID;
BEGIN
    IF public.request_agency_access(current_setting('test.code')) IS DISTINCT FROM 'pending'
       OR public.request_agency_access(current_setting('test.code')) IS DISTINCT FROM 'pending' THEN
        RAISE EXCEPTION 'Access request did not stay pending';
    END IF;
    IF (SELECT count(*) FROM public.my_agency_join_requests()) <> 1 THEN
        RAISE EXCEPTION 'Repeated signup produced the wrong number of requests';
    END IF;
    IF EXISTS (SELECT 1 FROM public.agencies WHERE id = agency)
       OR public.agency_join_code(agency) IS NOT NULL
       OR EXISTS (SELECT 1 FROM public.agency_pending_requests(agency)) THEN
        RAISE EXCEPTION 'Request was duplicated or granted access early';
    END IF;
    IF has_function_privilege('authenticated', 'public.accept_agency_invitation(uuid)', 'EXECUTE') THEN
        RAISE EXCEPTION 'The replaced invitation can still bypass approval';
    END IF;
END;
$$;

SET LOCAL request.jwt.claim.sub = 'ab000000-0000-4000-8000-000000000005';
SELECT public.request_agency_access(current_setting('test.code'));
SET LOCAL request.jwt.claim.sub = 'ab000000-0000-4000-8000-000000000004';
SELECT public.create_agency('Other Company', 'other-company');
DO $$
DECLARE agency UUID := current_setting('test.agency')::UUID;
BEGIN
    IF public.agency_join_code(agency) IS NOT NULL OR EXISTS (SELECT 1 FROM public.agency_pending_requests(agency)) THEN
        RAISE EXCEPTION 'Outside admin could inspect agency requests';
    END IF;
    BEGIN
        PERFORM public.review_agency_join_request(agency, gen_random_uuid(), true);
        RAISE EXCEPTION 'Outside admin can review agency requests';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claim.sub = 'ab000000-0000-4000-8000-000000000001';
DO $$
DECLARE agency UUID := current_setting('test.agency')::UUID;
BEGIN
    IF (SELECT count(*) FROM public.agency_pending_requests(agency)) <> 2 THEN
        RAISE EXCEPTION 'Administrator does not see both requests';
    END IF;
    PERFORM public.review_agency_join_request(agency, id, email = 'staff@example.test')
        FROM public.agency_pending_requests(agency);
    IF EXISTS (SELECT 1 FROM public.agency_pending_requests(agency)) THEN
        RAISE EXCEPTION 'Reviewed requests are still pending';
    END IF;
END;
$$;

SET LOCAL request.jwt.claim.sub = 'ab000000-0000-4000-8000-000000000002';
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.agency_memberships WHERE agency_id = current_setting('test.agency')::UUID AND role = 'sales_rep')
       OR EXISTS (SELECT 1 FROM public.my_agency_join_requests()) THEN
        RAISE EXCEPTION 'Approved salesperson cannot enter agency or request is still pending';
    END IF;
END;
$$;

SET LOCAL request.jwt.claim.sub = 'ab000000-0000-4000-8000-000000000005';
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.agencies WHERE id = current_setting('test.agency')::UUID)
       OR NOT EXISTS (SELECT 1 FROM public.my_agency_join_requests() WHERE status = 'declined')
       OR public.request_agency_access(current_setting('test.code')) IS DISTINCT FROM 'declined' THEN
        RAISE EXCEPTION 'Declined requester gained access or lost the decision';
    END IF;
END;
$$;

ROLLBACK;
