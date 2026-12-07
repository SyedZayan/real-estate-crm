BEGIN;

ALTER TABLE public.agency_leads
    ADD COLUMN stage TEXT NOT NULL DEFAULT 'New' CHECK (
        stage IN ('New', 'Contacted', 'Site Visit', 'Interested', 'Negotiation', 'Lost')
    ),
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX agency_leads_name_idx ON public.agency_leads (agency_id, name, id);
CREATE INDEX agency_bookings_active_lead_idx
    ON public.agency_bookings (agency_id, lead_id) WHERE cancelled_at IS NULL;

CREATE TABLE public.agency_lead_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agency_id UUID NOT NULL,
    lead_id UUID NOT NULL,
    author_id UUID NOT NULL,
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
    follow_up_on DATE,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (agency_id, lead_id) REFERENCES public.agency_leads (agency_id, id),
    FOREIGN KEY (agency_id, author_id) REFERENCES public.agency_memberships (agency_id, user_id)
);

CREATE INDEX agency_lead_notes_recent_idx ON public.agency_lead_notes (agency_id, lead_id, created_at DESC, id);
CREATE INDEX agency_lead_notes_follow_up_idx ON public.agency_lead_notes (agency_id, follow_up_on)
    WHERE completed_at IS NULL AND follow_up_on IS NOT NULL;

ALTER TABLE public.agency_lead_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agency_lead_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.agency_lead_notes TO authenticated;
CREATE POLICY agency_lead_notes_read ON public.agency_lead_notes FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.agency_leads l
                   WHERE l.id = agency_lead_notes.lead_id AND l.agency_id = agency_lead_notes.agency_id));

CREATE VIEW public.agency_lead_pipeline WITH (security_invoker = true) AS
SELECT l.id, l.agency_id, l.name, l.phone, l.assigned_to, l.stage AS saved_stage, l.created_at,
    CASE WHEN EXISTS (SELECT 1 FROM public.agency_bookings b
                      WHERE b.agency_id = l.agency_id AND b.lead_id = l.id AND b.cancelled_at IS NULL)
         THEN 'Booked' ELSE l.stage END AS stage
FROM public.agency_leads l;

REVOKE ALL ON public.agency_lead_pipeline FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.agency_lead_pipeline TO authenticated;

CREATE FUNCTION public.agency_assignable_members(p_agency UUID)
RETURNS TABLE (user_id UUID, email TEXT, role TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT m.user_id, u.email::TEXT, m.role
    FROM public.agency_memberships m JOIN auth.users u ON u.id = m.user_id
    WHERE m.agency_id = p_agency AND m.status = 'active'
      AND EXISTS (SELECT 1 FROM public.agency_memberships actor
                  WHERE actor.agency_id = p_agency AND actor.user_id = (SELECT auth.uid())
                    AND actor.role = 'admin' AND actor.status = 'active')
    ORDER BY u.email, m.user_id;
$$;

-- Serialize changes on the lead so reassignment and note updates cannot race.
CREATE FUNCTION public.require_agency_lead(p_agency UUID, p_lead UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor UUID := public.require_agency_role(p_agency, false);
BEGIN
    PERFORM 1 FROM public.agency_leads l WHERE l.agency_id = p_agency AND l.id = p_lead
      AND (l.assigned_to = actor OR EXISTS (
        SELECT 1 FROM public.agency_memberships m
        WHERE m.agency_id = p_agency AND m.user_id = actor AND m.role = 'admin' AND m.status = 'active'
      )) FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Lead unavailable';
    END IF;
    RETURN actor;
END;
$$;

CREATE FUNCTION public.update_agency_lead_stage(p_agency UUID, p_lead UUID, p_stage TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.require_agency_lead(p_agency, p_lead);
    UPDATE public.agency_leads SET stage = p_stage WHERE agency_id = p_agency AND id = p_lead;
END;
$$;

CREATE FUNCTION public.add_agency_lead_note(p_agency UUID, p_lead UUID, p_body TEXT, p_follow_up_on DATE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor UUID := public.require_agency_lead(p_agency, p_lead);
BEGIN
    INSERT INTO public.agency_lead_notes (agency_id, lead_id, author_id, body, follow_up_on)
    VALUES (p_agency, p_lead, actor, btrim(p_body), p_follow_up_on);
END;
$$;

CREATE FUNCTION public.complete_agency_follow_up(p_agency UUID, p_lead UUID, p_note UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.require_agency_lead(p_agency, p_lead);
    UPDATE public.agency_lead_notes SET completed_at = COALESCE(completed_at, now())
    WHERE agency_id = p_agency AND lead_id = p_lead AND id = p_note AND follow_up_on IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Follow-up unavailable'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.require_agency_lead(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agency_assignable_members(UUID), public.update_agency_lead_stage(UUID, UUID, TEXT),
    public.add_agency_lead_note(UUID, UUID, TEXT, DATE), public.complete_agency_follow_up(UUID, UUID, UUID)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agency_assignable_members(UUID), public.update_agency_lead_stage(UUID, UUID, TEXT),
    public.add_agency_lead_note(UUID, UUID, TEXT, DATE), public.complete_agency_follow_up(UUID, UUID, UUID)
    TO authenticated;

COMMIT;
