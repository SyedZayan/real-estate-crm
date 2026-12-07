BEGIN;

-- Inventory status is shared across the agency while customer details stay assigned.
CREATE FUNCTION public.agency_inventory_totals(p_agency UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT jsonb_build_object(
        'available', count(*) FILTER (WHERE b.id IS NULL),
        'booked', count(b.id)
    )
    FROM public.agency_memberships m
    JOIN public.agency_properties p ON p.agency_id = m.agency_id AND p.archived_at IS NULL
    LEFT JOIN public.agency_bookings b ON b.agency_id = p.agency_id AND b.property_id = p.id AND b.cancelled_at IS NULL
    WHERE m.agency_id = p_agency AND m.user_id = (SELECT auth.uid()) AND m.status = 'active';
$$;

-- Leave lead, note, and booking visibility to the caller's row security policies.
CREATE FUNCTION public.agency_overview(p_agency UUID, p_today DATE)
RETURNS JSONB LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
    SELECT jsonb_build_object(
        'stage_counts', COALESCE((
            SELECT jsonb_object_agg(stage, stage_count) FROM (
                SELECT stage, count(*) AS stage_count FROM public.agency_lead_pipeline
                WHERE agency_id = p_agency GROUP BY stage
            ) stages
        ), '{}'::JSONB),
        'inventory', public.agency_inventory_totals(p_agency),
        'due_today', (
            SELECT count(*) FROM public.agency_lead_notes
            WHERE agency_id = p_agency AND completed_at IS NULL AND follow_up_on = p_today
        ),
        'booking_values', COALESCE((
            SELECT jsonb_object_agg(currency, amount) FROM (
                SELECT currency, sum(asking_price) AS amount FROM public.agency_bookings
                WHERE agency_id = p_agency AND cancelled_at IS NULL GROUP BY currency
            ) amounts
        ), '{}'::JSONB)
    );
$$;

REVOKE ALL ON FUNCTION public.agency_inventory_totals(UUID), public.agency_overview(UUID, DATE)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agency_inventory_totals(UUID), public.agency_overview(UUID, DATE)
    TO authenticated;

COMMIT;
