-- 014 | Client shortlists. No anonymous table access.
begin;
create table public.client_shares(
 token uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.profiles(id) on delete cascade,
 units uuid[] not null, title text not null, contact text,
 created_at timestamptz not null default now(), expires_at timestamptz not null,
 revoked_at timestamptz, opens integer not null default 0
);
alter table public.client_shares enable row level security;
revoke all on public.client_shares from public,anon,authenticated;
grant select,update(revoked_at) on public.client_shares to authenticated;
create policy own_shares on public.client_shares for select to authenticated using(owner_id=auth.uid());
create policy revoke_share on public.client_shares for update to authenticated
 using(owner_id=auth.uid() and revoked_at is null) with check(owner_id=auth.uid() and revoked_at is not null);
create index shares_owner on public.client_shares(owner_id,created_at desc);

create function public.make_share(selection uuid[],caption text,days int,contact_number text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if cardinality(selection) not between 1 and 10 or days not in (1,3,7) or days is null
 or length(trim(caption)) not between 1 and 80 or
 (contact_number is not null and contact_number !~ '^[1-9][0-9]{7,14}$')
 then raise exception 'Check selection, title, contact and expiry.'; end if;
 if cardinality(selection) is distinct from (
 select count(*)::integer from public.units u join public.buildings b on b.id=u.building_id
 join public.map_project_access a on a.project_id=b.project_id and a.user_id=auth.uid()
 join public.profiles p on p.id=a.user_id
 where u.id=any(selection) and u.status='Available' and
 (p.role='admin' or (p.role='sales_rep' and u.assigned_to=p.id)))
 then raise exception 'One or more units are unavailable or access changed.'; end if;
 insert into public.client_shares(owner_id,units,title,contact,expires_at)
 values(auth.uid(),selection,trim(caption),contact_number,now()+days*interval '1 day') returning token into result;
 return result;
end $$;
revoke all on function public.make_share(uuid[],text,int,text) from public,anon;
grant execute on function public.make_share(uuid[],text,int,text) to authenticated;

-- Recheck current permissions on every view. Return only client-facing fields.
create function public.open_share(key_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 update public.client_shares set opens=opens+1 where token=key_id and revoked_at is null and expires_at>now();
 if not found then return null; end if;
 select jsonb_build_object('title',s.title,'agent',p.full_name,'contact',s.contact,'expires',s.expires_at,
 'items',jsonb_agg(jsonb_build_object(
 'name',coalesce(u.listing_name,u.unit_number),'project',pr.name,'city',coalesce(l.city,pr.city),
 'area',u.area_sqft,'type',u.type,'price',u.price,'currency',coalesce(l.currency,'USD'),
 'purpose',l.purpose,'beds',l.bedrooms,'baths',l.bathrooms,'district',l.neighborhood,
 'photo',coalesce(l.images[1],pr.featured_image),'images',l.images,
 'lat',round(l.lat::numeric,2),'lng',round(l.lng::numeric,2))
 order by array_position(s.units,u.id))) into result
 from public.client_shares s join public.profiles p on p.id=s.owner_id
 join public.units u on u.id=any(s.units) join public.buildings b on b.id=u.building_id
 join public.projects pr on pr.id=b.project_id
 join public.map_project_access a on a.project_id=pr.id and a.user_id=p.id
 left join public.unit_locations l on l.unit_id=u.id
 where s.token=key_id and u.status='Available' and
 (p.role='admin' or (p.role='sales_rep' and u.assigned_to=p.id))
 group by s.token,p.full_name;
 return result;
end $$;
revoke all on function public.open_share(uuid) from public;
grant execute on function public.open_share(uuid) to anon,authenticated;
notify pgrst,'reload schema';
commit;
