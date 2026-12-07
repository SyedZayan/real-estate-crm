-- Run against disposable PostgreSQL after migration 010.
BEGIN;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
    ('6a000000-0000-4000-8000-000000000001', 'owner@example.test', now()),
    ('6a000000-0000-4000-8000-000000000002', 'sara@example.test', now());
INSERT INTO public.agencies (id, name, slug) VALUES
    ('6a000000-0000-4000-8000-000000000010', 'Overview Test', 'overview-test');
INSERT INTO public.agency_memberships (agency_id, user_id, role) VALUES
    ('6a000000-0000-4000-8000-000000000010', '6a000000-0000-4000-8000-000000000001', 'admin'),
    ('6a000000-0000-4000-8000-000000000010', '6a000000-0000-4000-8000-000000000002', 'sales_rep');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '6a000000-0000-4000-8000-000000000001';

DO $$
DECLARE
    agency UUID := '6a000000-0000-4000-8000-000000000010';
    assigned UUID := public.add_agency_lead(agency, 'Sara buyer', '123');
    private UUID := public.add_agency_lead(agency, 'Owner buyer', '124');
    listing UUID := public.save_agency_property(agency, NULL, NULL, 'Unit A', 'Test Street', '', 300, 'PKR');
    report JSONB;
BEGIN
    PERFORM public.assign_agency_lead(agency, assigned, '6a000000-0000-4000-8000-000000000002');
    PERFORM public.add_agency_lead_note(agency, assigned, 'Follow up', DATE '2027-01-15');
    PERFORM public.add_agency_lead_note(agency, private, 'Private note', DATE '2027-01-15');
    PERFORM public.book_agency_property(agency, listing, private, 50, 1);
    report := public.agency_overview(agency, DATE '2027-01-15');

    IF report->'stage_counts' IS DISTINCT FROM '{"New":1,"Booked":1}'::JSONB
       OR report->'booking_values' IS DISTINCT FROM '{"PKR":300}'::JSONB
       OR report->'due_today' IS DISTINCT FROM '2'::JSONB THEN
        RAISE EXCEPTION 'Incorrect agency administrator overview: %', report;
    END IF;
END;
$$;

SET LOCAL request.jwt.claim.sub = '6a000000-0000-4000-8000-000000000002';
DO $$
DECLARE report JSONB := public.agency_overview('6a000000-0000-4000-8000-000000000010', DATE '2027-01-15');
BEGIN
    IF report->'stage_counts' IS DISTINCT FROM '{"New":1}'::JSONB
       OR report->'booking_values' IS DISTINCT FROM '{}'::JSONB
       OR report->'due_today' IS DISTINCT FROM '1'::JSONB
       OR report->'inventory' IS DISTINCT FROM '{"booked":1,"available":0}'::JSONB THEN
        RAISE EXCEPTION 'Incorrect salesperson overview: %', report;
    END IF;
END;
$$;

ROLLBACK;
