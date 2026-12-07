-- Run after the migrations on a disposable Supabase database.
BEGIN;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
    ('66000000-0000-4000-8000-000000000001', 'owner@example.test', now()),
    ('66000000-0000-4000-8000-000000000002', 'sara@example.test', now()),
    ('66000000-0000-4000-8000-000000000003', 'rep@example.test', now());

INSERT INTO public.agencies (id, name, slug) VALUES
    ('66000000-0000-4000-8000-000000000010', 'Test Agency', 'property-test'),
    ('66000000-0000-4000-8000-000000000011', 'Other Agency', 'other-property-test');
INSERT INTO public.agency_memberships (agency_id, user_id, role) VALUES
    ('66000000-0000-4000-8000-000000000010', '66000000-0000-4000-8000-000000000001', 'admin'),
    ('66000000-0000-4000-8000-000000000010', '66000000-0000-4000-8000-000000000002', 'sales_rep'),
    ('66000000-0000-4000-8000-000000000010', '66000000-0000-4000-8000-000000000003', 'sales_rep'),
    ('66000000-0000-4000-8000-000000000011', '66000000-0000-4000-8000-000000000001', 'admin');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '66000000-0000-4000-8000-000000000001';

DO $$
DECLARE
    agency CONSTANT UUID := '66000000-0000-4000-8000-000000000010';
    other_agency CONSTANT UUID := '66000000-0000-4000-8000-000000000011';
    property_id UUID;
    own_buyer UUID;
BEGIN
    property_id := public.save_agency_property(agency, NULL, NULL, 'A-101', 'High Street', '', 900, 'PKR');
    PERFORM public.save_agency_property(agency, property_id, 1, 'A-101', 'High Street', 'Updated', 1000, 'PKR');
    PERFORM public.save_agency_property(other_agency, NULL, NULL, 'Other listing', 'West Street', '', 900, 'PKR');
    own_buyer := public.add_agency_lead(agency, 'Assigned buyer', '123');
    PERFORM public.assign_agency_lead(agency, own_buyer, '66000000-0000-4000-8000-000000000002');
    FOR i IN 1..9 LOOP
        PERFORM public.add_agency_lead(agency, 'Office buyer ' || i, '124');
    END LOOP;
    PERFORM public.add_agency_lead(other_agency, 'Other agency buyer', '125');
    PERFORM set_config('test.property', property_id::TEXT, true);
    PERFORM set_config('test.lead', own_buyer::TEXT, true);
    INSERT INTO storage.objects (bucket_id, name) VALUES
        ('property-media', agency || '/' || property_id || '/66000000-0000-4000-8000-000000000020.jpg');
    BEGIN
        PERFORM public.save_agency_property(agency, property_id, 1, 'Stale', 'High Street', '', 1000, 'PKR');
        RAISE EXCEPTION USING ERRCODE = '22000', MESSAGE = 'Stale update was accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'PROPERTY_CHANGED' THEN RAISE; END IF;
    END;
END;
$$;

SET LOCAL request.jwt.claim.sub = '66000000-0000-4000-8000-000000000002';
DO $$
DECLARE
    agency CONSTANT UUID := '66000000-0000-4000-8000-000000000010';
    property_id UUID := current_setting('test.property')::UUID;
    buyer_id UUID := current_setting('test.lead')::UUID;
BEGIN
    IF (SELECT count(*) FROM public.agency_leads) <> 1 OR (SELECT count(*) FROM public.agency_properties) <> 1 THEN
        RAISE EXCEPTION 'Sara could see someone else’s leads or properties';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'property-media') THEN
        RAISE EXCEPTION 'Sales representative could not read an agency photo';
    END IF;
    BEGIN
        INSERT INTO storage.objects (bucket_id, name) VALUES
            ('property-media', agency || '/' || property_id || '/66000000-0000-4000-8000-000000000021.jpg');
        RAISE EXCEPTION 'Sales representative could upload a photo';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM public.remove_agency_property(agency, property_id);
        RAISE EXCEPTION 'Sales representative could remove the property';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    PERFORM set_config('test.booking', public.book_agency_property(agency, property_id, buyer_id, 100, 2)::TEXT, true);
    BEGIN
        PERFORM public.book_agency_property(agency, property_id, buyer_id, 100, 2);
        RAISE EXCEPTION 'Duplicate booking succeeded';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claim.sub = '66000000-0000-4000-8000-000000000003';
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.agency_leads) OR EXISTS (SELECT 1 FROM public.agency_bookings) THEN
        RAISE EXCEPTION 'Another rep could read buyer or booking details';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.agency_booked_properties('66000000-0000-4000-8000-000000000010',
        ARRAY[current_setting('test.property')::UUID])) THEN
        RAISE EXCEPTION 'Another rep could not see inventory availability';
    END IF;
    BEGIN
        PERFORM public.book_agency_property('66000000-0000-4000-8000-000000000010',
            current_setting('test.property')::UUID, current_setting('test.lead')::UUID, 100, 2);
        RAISE EXCEPTION 'Another rep could use Sara’s buyer';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claim.sub = '66000000-0000-4000-8000-000000000001';
DO $$
DECLARE
    agency CONSTANT UUID := '66000000-0000-4000-8000-000000000010';
    listing UUID := current_setting('test.property')::UUID;
BEGIN
    BEGIN
        PERFORM public.remove_agency_property(agency, listing);
        RAISE EXCEPTION USING ERRCODE = '22000', MESSAGE = 'Booked property was removed';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'PROPERTY_BOOKED' THEN RAISE; END IF;
    END;

    PERFORM public.cancel_agency_booking(agency, listing, current_setting('test.booking')::UUID);
    IF EXISTS (SELECT 1 FROM public.agency_booked_properties(agency, ARRAY[listing])) THEN
        RAISE EXCEPTION 'Cancelled booking left the property unavailable';
    END IF;
    PERFORM public.remove_agency_property(agency, listing);
    IF EXISTS (SELECT 1 FROM public.agency_properties p WHERE p.id = listing)
       OR EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'property-media')
       OR NOT EXISTS (SELECT 1 FROM public.agency_bookings WHERE property_id = listing AND cancelled_at IS NOT NULL)
    THEN
        RAISE EXCEPTION 'Removal did not hide the property and media while preserving booking history';
    END IF;
END;
$$;

ROLLBACK;
