BEGIN;

CREATE TABLE public.agency_properties (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agency_id UUID NOT NULL REFERENCES public.agencies(id),
    name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
    address TEXT NOT NULL CHECK (char_length(btrim(address)) BETWEEN 1 AND 300),
    details TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 4000),
    asking_price NUMERIC(14, 2) NOT NULL CHECK (asking_price > 0 AND asking_price <= 999999999999.99),
    currency TEXT NOT NULL CHECK (currency IN ('PKR', 'USD', 'AED', 'GBP', 'EUR')),
    version INTEGER NOT NULL DEFAULT 1,
    archived_at TIMESTAMPTZ,
    UNIQUE (agency_id, id)
);

CREATE TABLE public.agency_leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agency_id UUID NOT NULL REFERENCES public.agencies(id),
    name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
    phone TEXT NOT NULL CHECK (char_length(btrim(phone)) BETWEEN 1 AND 40),
    assigned_to UUID NOT NULL,
    UNIQUE (agency_id, id),
    FOREIGN KEY (agency_id, assigned_to) REFERENCES public.agency_memberships(agency_id, user_id)
);

CREATE TABLE public.agency_bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agency_id UUID NOT NULL REFERENCES public.agencies(id),
    property_id UUID NOT NULL,
    lead_id UUID NOT NULL,
    booked_by UUID NOT NULL,
    asking_price NUMERIC(14, 2) NOT NULL,
    currency TEXT NOT NULL,
    deposit NUMERIC(14, 2) NOT NULL CHECK (deposit >= 0 AND deposit <= asking_price),
    booked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    cancelled_at TIMESTAMPTZ,
    FOREIGN KEY (agency_id, property_id) REFERENCES public.agency_properties(agency_id, id),
    FOREIGN KEY (agency_id, lead_id) REFERENCES public.agency_leads(agency_id, id),
    FOREIGN KEY (agency_id, booked_by) REFERENCES public.agency_memberships(agency_id, user_id)
);

CREATE UNIQUE INDEX agency_bookings_one_active_idx
    ON public.agency_bookings (property_id) WHERE cancelled_at IS NULL;
CREATE INDEX agency_properties_active_name_idx
    ON public.agency_properties (agency_id, name, id) WHERE archived_at IS NULL;
CREATE INDEX agency_bookings_lead_idx ON public.agency_bookings (agency_id, lead_id);
CREATE INDEX agency_leads_assignee_idx ON public.agency_leads (agency_id, assigned_to);

ALTER TABLE public.agency_properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_bookings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.agency_properties, public.agency_leads, public.agency_bookings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.agency_properties, public.agency_leads, public.agency_bookings TO authenticated;

CREATE POLICY agency_properties_read ON public.agency_properties FOR SELECT TO authenticated
    USING (archived_at IS NULL AND EXISTS (
        SELECT 1 FROM public.agency_memberships m WHERE m.agency_id = agency_properties.agency_id
    ));

CREATE POLICY agency_leads_read ON public.agency_leads FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.agency_memberships m WHERE m.agency_id = agency_leads.agency_id
        AND (m.role = 'admin' OR agency_leads.assigned_to = (SELECT auth.uid()))
    ));

CREATE POLICY agency_bookings_read ON public.agency_bookings FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.agency_leads l
                   WHERE l.agency_id = agency_bookings.agency_id AND l.id = agency_bookings.lead_id));

CREATE FUNCTION public.require_agency_role(p_agency UUID, p_admin BOOLEAN)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor UUID := auth.uid();
BEGIN
    PERFORM 1 FROM public.agency_memberships m
    WHERE m.agency_id = p_agency AND m.user_id = actor AND m.status = 'active'
      AND (NOT p_admin OR m.role = 'admin')
    FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Agency access required'; END IF;
    RETURN actor;
END;
$$;

CREATE FUNCTION public.save_agency_property(
    p_agency UUID, p_property UUID, p_version INTEGER, p_name TEXT, p_address TEXT,
    p_details TEXT, p_price NUMERIC, p_currency TEXT
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE property_id UUID;
BEGIN
    PERFORM public.require_agency_role(p_agency, true);
    IF p_property IS NULL THEN
        INSERT INTO public.agency_properties (agency_id, name, address, details, asking_price, currency)
        VALUES (p_agency, btrim(p_name), btrim(p_address), btrim(p_details), p_price, p_currency)
        RETURNING id INTO property_id;
    ELSE
        UPDATE public.agency_properties
        SET name = btrim(p_name), address = btrim(p_address), details = btrim(p_details),
            asking_price = p_price, currency = p_currency, version = version + 1
        WHERE id = p_property AND agency_id = p_agency AND archived_at IS NULL AND version = p_version
        RETURNING id INTO property_id;
        IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PROPERTY_CHANGED'; END IF;
    END IF;
    RETURN property_id;
END;
$$;

CREATE FUNCTION public.remove_agency_property(p_agency UUID, p_property UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.require_agency_role(p_agency, true);
    PERFORM 1 FROM public.agency_properties
    WHERE agency_id = p_agency AND id = p_property AND archived_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PROPERTY_CHANGED'; END IF;
    IF EXISTS (SELECT 1 FROM public.agency_bookings WHERE property_id = p_property AND cancelled_at IS NULL)
    THEN RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PROPERTY_BOOKED'; END IF;

    UPDATE public.agency_properties SET archived_at = now() WHERE id = p_property;
END;
$$;

CREATE FUNCTION public.add_agency_lead(p_agency UUID, p_name TEXT, p_phone TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    actor UUID := public.require_agency_role(p_agency, false);
    lead_id UUID;
BEGIN
    INSERT INTO public.agency_leads (agency_id, name, phone, assigned_to)
    VALUES (p_agency, btrim(p_name), btrim(p_phone), actor) RETURNING id INTO lead_id;
    RETURN lead_id;
END;
$$;

CREATE FUNCTION public.assign_agency_lead(p_agency UUID, p_lead UUID, p_user UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.require_agency_role(p_agency, true);
    PERFORM 1 FROM public.agency_memberships
    WHERE agency_id = p_agency AND user_id = p_user AND status = 'active' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Active agency member required'; END IF;
    UPDATE public.agency_leads SET assigned_to = p_user WHERE agency_id = p_agency AND id = p_lead;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Lead unavailable'; END IF;
END;
$$;

CREATE FUNCTION public.book_agency_property(p_agency UUID, p_property UUID, p_lead UUID, p_deposit NUMERIC, p_version INTEGER)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    actor UUID := public.require_agency_role(p_agency, false);
    property public.agency_properties;
    booking_id UUID;
BEGIN
    SELECT * INTO property FROM public.agency_properties
    WHERE agency_id = p_agency AND id = p_property AND archived_at IS NULL FOR UPDATE;
    IF NOT FOUND OR property.version IS DISTINCT FROM p_version
    THEN RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PROPERTY_CHANGED'; END IF;

    PERFORM 1 FROM public.agency_leads l WHERE l.agency_id = p_agency AND l.id = p_lead
      AND (l.assigned_to = actor OR EXISTS (
          SELECT 1 FROM public.agency_memberships m
          WHERE m.agency_id = p_agency AND m.user_id = actor AND m.role = 'admin' AND m.status = 'active'
      )) FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Lead unavailable'; END IF;

    INSERT INTO public.agency_bookings (agency_id, property_id, lead_id, booked_by, asking_price, currency, deposit)
    VALUES (p_agency, p_property, p_lead, actor, property.asking_price, property.currency, p_deposit)
    RETURNING id INTO booking_id;
    RETURN booking_id;
END;
$$;

CREATE FUNCTION public.cancel_agency_booking(p_agency UUID, p_property UUID, p_booking UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.require_agency_role(p_agency, true);
    PERFORM 1 FROM public.agency_properties WHERE agency_id = p_agency AND id = p_property FOR UPDATE;
    UPDATE public.agency_bookings SET cancelled_at = now()
    WHERE agency_id = p_agency AND property_id = p_property AND id = p_booking AND cancelled_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'BOOKING_CHANGED'; END IF;
END;
$$;

-- Expose availability without exposing customer or deposit information to other agents.
CREATE FUNCTION public.agency_booked_properties(p_agency UUID, p_properties UUID[])
RETURNS TABLE (property_id UUID) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT b.property_id FROM public.agency_bookings b
    JOIN public.agency_memberships m ON m.agency_id = b.agency_id
    WHERE b.agency_id = p_agency AND b.property_id = ANY(p_properties) AND m.user_id = (SELECT auth.uid())
      AND m.status = 'active' AND b.cancelled_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.require_agency_role(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_agency_property(UUID, UUID, INTEGER, TEXT, TEXT, TEXT, NUMERIC, TEXT),
    public.remove_agency_property(UUID, UUID), public.add_agency_lead(UUID, TEXT, TEXT),
    public.assign_agency_lead(UUID, UUID, UUID), public.book_agency_property(UUID, UUID, UUID, NUMERIC, INTEGER),
    public.cancel_agency_booking(UUID, UUID, UUID), public.agency_booked_properties(UUID, UUID[])
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_agency_property(UUID, UUID, INTEGER, TEXT, TEXT, TEXT, NUMERIC, TEXT),
    public.remove_agency_property(UUID, UUID), public.add_agency_lead(UUID, TEXT, TEXT),
    public.assign_agency_lead(UUID, UUID, UUID), public.book_agency_property(UUID, UUID, UUID, NUMERIC, INTEGER),
    public.cancel_agency_booking(UUID, UUID, UUID), public.agency_booked_properties(UUID, UUID[])
    TO authenticated;

COMMIT;
