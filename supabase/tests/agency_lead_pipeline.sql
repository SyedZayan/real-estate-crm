-- Run with psql against a disposable database after applying the migrations.
BEGIN;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
    ('68000000-0000-4000-8000-000000000001', 'owner@example.test', now()),
    ('68000000-0000-4000-8000-000000000002', 'sara@example.test', now()),
    ('68000000-0000-4000-8000-000000000003', 'agent@example.test', now()),
    ('68000000-0000-4000-8000-000000000004', 'other@example.test', now());
INSERT INTO public.agencies (id, name, slug) VALUES
    ('68000000-0000-4000-8000-000000000010', 'Lead Test Agency', 'leads-test'),
    ('68000000-0000-4000-8000-000000000011', 'Other Lead Agency', 'leads-test-other');
INSERT INTO public.agency_memberships (agency_id, user_id, role) VALUES
    ('68000000-0000-4000-8000-000000000010', '68000000-0000-4000-8000-000000000001', 'admin'),
    ('68000000-0000-4000-8000-000000000010', '68000000-0000-4000-8000-000000000002', 'sales_rep'),
    ('68000000-0000-4000-8000-000000000010', '68000000-0000-4000-8000-000000000003', 'sales_rep'),
    ('68000000-0000-4000-8000-000000000011', '68000000-0000-4000-8000-000000000004', 'admin');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '68000000-0000-4000-8000-000000000001';

DO $$
DECLARE
    agency CONSTANT UUID := '68000000-0000-4000-8000-000000000010';
    sara CONSTANT UUID := '68000000-0000-4000-8000-000000000002';
    lead_id UUID := public.add_agency_lead(agency, 'Sara Buyer', '123');
    listing UUID := public.save_agency_property(agency, NULL, NULL, 'Test unit', 'High Street', '', 1000, 'PKR');
    booking UUID;
BEGIN
    FOR i IN 1..9 LOOP
        PERFORM public.add_agency_lead(agency, 'Office Buyer ' || i, '124');
    END LOOP;
    PERFORM public.assign_agency_lead(agency, lead_id, sara);
    PERFORM public.update_agency_lead_stage(agency, lead_id, 'Site Visit');
    booking := public.book_agency_property(agency, listing, lead_id, 50, 1);

    IF NOT EXISTS (SELECT 1 FROM public.agency_lead_pipeline WHERE id = lead_id AND stage = 'Booked')
       OR (SELECT count(*) FROM public.agency_assignable_members(agency)) <> 3
       OR EXISTS (SELECT 1 FROM public.agency_assignable_members('68000000-0000-4000-8000-000000000011')) THEN
        RAISE EXCEPTION 'Booking stage or administrator roster is wrong';
    END IF;

    PERFORM public.cancel_agency_booking(agency, listing, booking);
    IF NOT EXISTS (SELECT 1 FROM public.agency_lead_pipeline WHERE id = lead_id AND stage = 'Site Visit') THEN
        RAISE EXCEPTION 'Cancellation did not restore the pipeline stage';
    END IF;
    PERFORM set_config('test.lead', lead_id::TEXT, true);
END;
$$;

SET LOCAL request.jwt.claim.sub = '68000000-0000-4000-8000-000000000002';
DO $$
DECLARE
    agency CONSTANT UUID := '68000000-0000-4000-8000-000000000010';
    buyer UUID := current_setting('test.lead')::UUID;
    note_id UUID;
BEGIN
    IF (SELECT count(*) FROM public.agency_lead_pipeline) <> 1
       OR EXISTS (SELECT 1 FROM public.agency_lead_pipeline WHERE name ILIKE '%Office%')
       OR EXISTS (SELECT 1 FROM public.agency_assignable_members(agency)) THEN
        RAISE EXCEPTION 'Sara can see other leads or the administrator roster';
    END IF;

    PERFORM public.add_agency_lead_note(agency, buyer, 'Call after viewing', DATE '2027-01-15');
    SELECT id INTO STRICT note_id FROM public.agency_lead_notes WHERE lead_id = buyer;
    PERFORM public.complete_agency_follow_up(agency, buyer, note_id);
    IF NOT EXISTS (SELECT 1 FROM public.agency_lead_notes WHERE id = note_id AND completed_at IS NOT NULL) THEN
        RAISE EXCEPTION 'Follow-up was not completed';
    END IF;
END;
$$;

SET LOCAL request.jwt.claim.sub = '68000000-0000-4000-8000-000000000001';
SELECT public.assign_agency_lead('68000000-0000-4000-8000-000000000010',
    current_setting('test.lead')::UUID, '68000000-0000-4000-8000-000000000003');

SET LOCAL request.jwt.claim.sub = '68000000-0000-4000-8000-000000000002';
DO $$
DECLARE buyer UUID := current_setting('test.lead')::UUID;
BEGIN
    IF EXISTS (SELECT 1 FROM public.agency_lead_pipeline WHERE id = buyer)
       OR EXISTS (SELECT 1 FROM public.agency_lead_notes WHERE lead_id = buyer) THEN
        RAISE EXCEPTION 'Previous assignee still sees the lead or its notes';
    END IF;
    BEGIN
        PERFORM public.update_agency_lead_stage('68000000-0000-4000-8000-000000000010', buyer, 'Lost');
        RAISE EXCEPTION 'Previous assignee still updates the lead';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claim.sub = '68000000-0000-4000-8000-000000000003';
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.agency_lead_pipeline WHERE id = current_setting('test.lead')::UUID)
       OR NOT EXISTS (SELECT 1 FROM public.agency_lead_notes WHERE lead_id = current_setting('test.lead')::UUID) THEN
        RAISE EXCEPTION 'New assignee cannot see the lead and notes';
    END IF;
END;
$$;

ROLLBACK;
