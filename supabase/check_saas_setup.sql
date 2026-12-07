-- Read-only schema check for the Supabase SQL Editor. It returns no customer data.
WITH expected (migration, relation_name) AS (
    VALUES ('004', 'public.agencies'),
           ('005', 'public.agency_invitations'),
           ('006', 'public.agency_properties'),
           ('006', 'public.agency_leads'),
           ('006', 'public.agency_bookings'),
           ('008', 'public.agency_lead_notes'),
           ('008', 'public.agency_lead_pipeline'),
           ('011', 'public.agency_join_codes'),
           ('011', 'public.agency_join_requests')
)
SELECT migration, relation_name AS item,
       CASE WHEN to_regclass(relation_name) IS NULL THEN 'Missing' ELSE 'Present' END AS status
FROM expected
UNION ALL
SELECT '007', 'property-media bucket',
       COALESCE((SELECT CASE WHEN public THEN 'Public' ELSE 'Private' END
                 FROM storage.buckets WHERE id = 'property-media'), 'Missing')
UNION ALL
SELECT '009', 'salesperson access control',
       CASE WHEN to_regprocedure('public.set_agency_sales_access(uuid,uuid,boolean)') IS NULL
            THEN 'Missing' ELSE 'Present' END
UNION ALL
SELECT '010', 'agency overview',
       CASE WHEN to_regprocedure('public.agency_overview(uuid,date)') IS NULL THEN 'Missing' ELSE 'Present' END
UNION ALL
SELECT 'Legacy', 'anonymous CRM policies',
       CASE WHEN EXISTS (
           SELECT 1 FROM pg_policies WHERE schemaname = 'public'
           AND tablename IN ('leads', 'lead_notes', 'projects', 'buildings', 'units', 'bookings', 'profiles')
           AND 'anon' = ANY(roles)
       ) THEN 'Present' ELSE 'Absent' END
ORDER BY migration, item;
