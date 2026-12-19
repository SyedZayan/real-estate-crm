begin;
-- Explicit grants only. Demo profiles can be edited anonymously, so their
-- role alone must never be enough to grant access to coordinates.
create table public.map_project_access (
 user_id uuid not null references auth.users on delete cascade,
 project_id uuid not null references public.projects on delete cascade,
 can_edit boolean not null default false,
 primary key(user_id,project_id)
);
alter table public.map_project_access enable row level security;
revoke all on public.map_project_access from anon,authenticated;
grant select on public.map_project_access to authenticated;
create policy own_access on public.map_project_access for select to authenticated
 using (user_id=(select auth.uid()));

create table public.unit_locations (
 unit_id uuid primary key references public.units on delete cascade,
 country text not null check(length(trim(country)) between 1 and 120),
 city text not null check(length(trim(city)) between 1 and 120),
 neighborhood text not null default '' check(length(neighborhood)<=160),
 address text not null check(length(trim(address)) between 1 and 500),
 lng float8 not null check(lng between -180 and 180),
 lat float8 not null check(lat between -90 and 90),
 currency text not null default 'USD' check(currency ~ '^[A-Z]{3}$'),
 purpose text not null check(purpose in ('Sale','Rent')),
 bedrooms int check(bedrooms between 0 and 100),
 bathrooms int check(bathrooms between 0 and 100),
 images text[] not null default '{}' check(cardinality(images)<=12 and octet_length(array_to_string(images,','))<=24000)
);
create index unit_coordinates on public.unit_locations using gist(point(lng,lat));
alter table public.unit_locations enable row level security;
revoke all on public.unit_locations from anon,authenticated;
grant select,insert,update,delete on public.unit_locations to authenticated;

create view public.map_permissions with(security_invoker=true) as
 select u.id unit_id, (a.can_edit and p.role='admin') editable
 from public.map_project_access a join public.profiles p on p.id=a.user_id
 join public.buildings b on b.project_id=a.project_id join public.units u on u.building_id=b.id
 where a.user_id=(select auth.uid()) and p.role in ('admin','sales_rep');
grant select on public.map_permissions to authenticated;
create policy read_locations on public.unit_locations for select to authenticated
 using(unit_id in (select unit_id from public.map_permissions));
create policy manage_locations on public.unit_locations for all to authenticated
 using(unit_id in (select unit_id from public.map_permissions where editable))
 with check(unit_id in (select unit_id from public.map_permissions where editable));

create view public.mapped_units with(security_invoker=true) as
 select l.*,u.price,u.type,u.floor,u.area_sqft,u.unit_number,u.status,
 b.name building,p.name project,p.featured_image,p.description
 from public.unit_locations l join public.units u on u.id=l.unit_id
 join public.buildings b on b.id=u.building_id join public.projects p on p.id=b.project_id;
grant select on public.mapped_units to authenticated;

create function public.search_mapped_units(
 filters jsonb default '{}', west float8 default -180,south float8 default -90,
 east float8 default 180,north float8 default 90, boundary polygon default null,
 center_lng float8 default null,center_lat float8 default null,radius_km float8 default null
) returns setof public.mapped_units language sql stable security invoker set search_path='' as $$
 select m.* from public.mapped_units m
 where west between -180 and 180 and east between -180 and 180
 and south between -90 and north and north<=90
 and (case when west<=east then point(lng,lat) <@ box(point(west,south),point(east,north))
 else lat between south and north and (lng>=west or lng<=east) end)
 and (boundary is null or (npoints(boundary) between 3 and 128 and point(lng,lat) <@ boundary))
 and (radius_km is null or (center_lat between -90 and 90 and center_lng between -180 and 180
 and radius_km between 0 and 20016 and
 12742*asin(sqrt(least(1,power(sin(radians(lat-center_lat)/2),2)+
 cos(radians(center_lat))*cos(radians(lat))*power(sin(radians(lng-center_lng)/2),2))))<=radius_km))
 and price>=coalesce((filters->>'min')::numeric,0)
 and price<=coalesce((filters->>'max')::numeric,1e14)
 and area_sqft>=coalesce((filters->>'area')::numeric,0)
 and area_sqft<=coalesce((filters->>'maxArea')::numeric,1e9)
 and (not filters?'beds' or bedrooms>=(filters->>'beds')::int)
 and (not filters?'baths' or bathrooms>=(filters->>'baths')::int)
 and type=coalesce(filters->>'type',type)
 and purpose=coalesce(filters->>'purpose',purpose)
 and currency=coalesce(filters->>'currency',currency)
 and status=coalesce(filters->>'status',status)
 order by unit_id
$$;
revoke execute on function public.search_mapped_units from public,anon;
grant execute on function public.search_mapped_units to authenticated;
commit;
