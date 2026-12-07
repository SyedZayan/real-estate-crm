BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('property-media', 'property-media', false, 26214400,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']);

CREATE FUNCTION public.can_access_property_media(p_path TEXT, p_admin BOOLEAN)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.agency_properties p
        JOIN public.agency_memberships m ON m.agency_id = p.agency_id
        WHERE p.agency_id::TEXT = split_part(p_path, '/', 1)
          AND p.id::TEXT = split_part(p_path, '/', 2)
          AND (NOT p_admin OR m.role = 'admin')
    );
$$;

REVOKE ALL ON FUNCTION public.can_access_property_media(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_property_media(TEXT, BOOLEAN) TO authenticated;

CREATE POLICY agency_property_media_read ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'property-media' AND public.can_access_property_media(name, false));

CREATE POLICY agency_property_media_upload ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'property-media'
        AND name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|mp4|webm)$'
        AND public.can_access_property_media(name, true));

CREATE POLICY agency_property_media_remove ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'property-media' AND public.can_access_property_media(name, true));

COMMIT;
