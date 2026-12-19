-- 013 | Lead preferences and permission-scoped recommendations. Apply after 012.
begin;
alter table public.leads
 add column budget_currency text not null default 'USD' check(budget_currency ~ '^[A-Z]{3}$'),
 add column desired_city text check(length(desired_city)<=120),
 add column locality text check(length(locality)<=160),
 add column purpose text check(purpose in ('Sale','Rent')),
 add column min_beds integer check(min_beds between 0 and 100),
 add column min_baths integer check(min_baths between 0 and 100),
 add column min_area integer check(min_area between 1 and 100000000);
grant insert(budget_currency,desired_city,locality,purpose,min_beds,min_baths,min_area),
 update(budget_currency,desired_city,locality,purpose,min_beds,min_baths,min_area) on public.leads to authenticated;
create index match_available_units on public.units(price,id) where status='Available';
create index match_market on public.unit_locations(currency,lower(trim(city)),purpose,unit_id);

create function public.match_properties(target uuid,skip_rows integer default 0)
returns setof public.mapped_units language sql stable security invoker set search_path='' as $$
 select m.* from public.leads l join public.mapped_units m on m.currency=l.budget_currency
 where l.id=target and l.archived_at is null and m.status='Available'
 and (l.purpose is null or m.purpose=l.purpose)
 and (l.desired_city is null or lower(trim(m.city))=lower(trim(l.desired_city)))
 and (l.preferred_type is null or lower(m.type)=lower(l.preferred_type))
 and m.price>=coalesce(l.budget_min,0) and (coalesce(l.budget_max,0)=0 or m.price<=l.budget_max)
 and (l.min_beds is null or m.bedrooms>=l.min_beds)
 and (l.min_baths is null or m.bathrooms>=l.min_baths)
 and (l.min_area is null or m.area_sqft>=l.min_area)
 order by case when l.locality is null then 0
 when lower(trim(m.neighborhood))=lower(trim(l.locality)) then 0
 when strpos(lower(m.neighborhood||' '||m.address),lower(trim(l.locality)))>0 then 1 else 2 end,
 m.price,m.unit_id
 limit 7 offset greatest(0,skip_rows)
$$;
revoke all on function public.match_properties(uuid,integer) from public,anon;
grant execute on function public.match_properties(uuid,integer) to authenticated;

create function public.audit_preferences() returns trigger language plpgsql security definer set search_path='' as $$
declare k text; delta jsonb:='{}';
begin
 foreach k in array array['budget_currency','desired_city','locality','purpose','min_beds','min_baths','min_area'] loop
 if to_jsonb(old)->>k is distinct from to_jsonb(new)->>k then
 delta:=delta||jsonb_build_object(k,jsonb_build_array(to_jsonb(old)->>k,to_jsonb(new)->>k)); end if;
 end loop;
 if delta<>'{}' then perform public.record_lead_event(new.id,'Preferences updated',delta); end if;
 return new;
end $$;
create trigger preferences_history after update of budget_currency,desired_city,locality,purpose,min_beds,min_baths,min_area
 on public.leads for each row execute function public.audit_preferences();
notify pgrst,'reload schema';
commit;
