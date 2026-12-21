begin;
alter table public.units add column listing_name text check (length(trim(listing_name)) between 1 and 120),
 add column assigned_to uuid references public.profiles(id) on delete set null;
create index units_assignee on public.units(assigned_to,building_id);

-- Project membership from 005 remains mandatory. This adds the per-unit check.
create policy unit_assignment on public.units as restrictive for select to authenticated
 using ((select public.is_admin()) or assigned_to=(select auth.uid()));
revoke select on public.units from anon;
revoke update on public.units from authenticated,anon;
create or replace view public.mapped_units with(security_invoker=true) as
 select l.*,u.price,u.type,u.floor,u.area_sqft,u.unit_number,u.status,
 b.name building,p.name project,p.featured_image,p.description,u.listing_name,b.project_id
 from public.unit_locations l join public.units u on u.id=l.unit_id
 join public.buildings b on b.id=u.building_id join public.projects p on p.id=b.project_id;

-- Only editors can see the roster of sales reps for their own project.
create function public.listing_reps() returns table(project_id uuid,rep_id uuid,rep_name text)
language sql stable security definer set search_path='' as $$
 select a.project_id,p.id,p.full_name from public.map_project_access mine
 join public.map_project_access a on a.project_id=mine.project_id
 join public.profiles p on p.id=a.user_id
 where mine.user_id=auth.uid() and mine.can_edit and public.is_admin() and p.role='sales_rep'
 order by p.full_name,p.id
$$;
create function public.edit_listing(target uuid, expected timestamptz, title text, amount numeric, availability text, rep uuid)
returns void language plpgsql security definer set search_path='' as $$
declare project uuid; previous public.units%rowtype;
begin
 select u.* into previous from public.units u join public.buildings b on b.id=u.building_id
 join public.map_project_access a on a.project_id=b.project_id
 where u.id=target and a.user_id=auth.uid() and a.can_edit and public.is_admin() for update of u;
 if not found then raise exception 'Listing is unavailable or access was removed.'; end if;
 if previous.updated_at is distinct from expected then raise exception 'Listing changed. Reopen it before saving.'; end if;
 if amount is null or amount not between 0.01 and 999999999999.99 or round(amount,2)<>amount
 or availability is null or availability not in ('Available','Booked') or length(trim(title))>120
 then raise exception 'Check listing name, price and status.'; end if;
 select project_id into project from public.buildings where id=previous.building_id;
 if rep is not null and not exists(select 1 from public.listing_reps() r where r.project_id=project and r.rep_id=rep)
 then raise exception 'Choose a sales representative with access to this project.'; end if;
 if availability='Available' and exists(select 1 from public.bookings where unit_id=target and status='Confirmed')
 then raise exception 'This unit has a confirmed booking. Resolve the booking before reopening it.'; end if;
 update public.units set listing_name=nullif(trim(title),''),price=amount,status=availability,
 assigned_to=rep,updated_at=clock_timestamp() where id=target;
end $$;
revoke all on function public.listing_reps(),public.edit_listing(uuid,timestamptz,text,numeric,text,uuid) from public,anon;
grant execute on function public.listing_reps(),public.edit_listing(uuid,timestamptz,text,numeric,text,uuid) to authenticated;

-- The original booking procedure runs as its owner. Lock the unit and check
-- membership before delegating so reassignment cannot race a booking.
alter function public.book_property_unit(uuid,uuid,uuid,numeric,text) rename to book_unit_internal;
revoke all on function public.book_unit_internal(uuid,uuid,uuid,numeric,text) from public,anon,authenticated;
create function public.book_property_unit(p_lead_id uuid,p_unit_id uuid,p_booked_by uuid,p_amount numeric,p_notes text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.units u join public.buildings b on b.id=u.building_id
 join public.map_project_access a on a.project_id=b.project_id
 where u.id=p_unit_id and a.user_id=auth.uid() and p_booked_by=auth.uid()
 and (public.is_admin() or u.assigned_to=auth.uid()) for update of u;
 if not found then raise exception 'Listing is unavailable or access was removed.'; end if;
 return public.book_unit_internal(p_lead_id,p_unit_id,p_booked_by,p_amount,p_notes);
end $$;
revoke all on function public.book_property_unit(uuid,uuid,uuid,numeric,text) from public,anon;
grant execute on function public.book_property_unit(uuid,uuid,uuid,numeric,text) to authenticated;
notify pgrst,'reload schema';
commit;
