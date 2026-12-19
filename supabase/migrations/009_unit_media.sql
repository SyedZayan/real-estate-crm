-- 009 | Private property and unit media. Requires 007 Team Management.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('unit-media','unit-media',false,41943040,array['image/webp','video/mp4','video/webm']);

alter table public.units add column media text[] not null default '{}';
alter table public.units add column media_cover text generated always as (media[1]) stored;
alter table public.projects add column media_cover text;
-- Keep galleries out of the project record returned with every unit.
create table public.project_media(
 id uuid primary key references public.projects on delete cascade,
 media text[] not null
);
alter table public.project_media enable row level security;
revoke all on public.project_media from public,anon,authenticated;
grant select on public.project_media to authenticated;
create policy project_gallery on public.project_media for select to authenticated
 using (exists(select 1 from public.projects p where p.id=project_media.id));
create index project_media_idx on public.project_media using gin(media);
create index units_media_idx on public.units using gin(media);
create or replace view public.mapped_units with(security_invoker=true) as
 select l.*,u.price,u.type,u.floor,u.area_sqft,u.unit_number,u.status,
 b.name building,p.name project,p.featured_image,p.description,u.listing_name,b.project_id,
 u.media_cover
 from public.unit_locations l join public.units u on u.id=l.unit_id
 join public.buildings b on b.id=u.building_id join public.projects p on p.id=b.project_id;

-- A director can stage a new project's files under their own user ID.
create function public.media_editor(path text) returns boolean language sql stable security definer set search_path='' as $$
 select (public.team_director() and split_part(path,'/',1)=auth.uid()::text
 and not exists(select 1 from public.project_media p where p.media @> array[regexp_replace(path,'\.thumb\.webp$','')]))
 or (public.is_admin() and exists(select 1 from public.map_project_access a
 where a.user_id=auth.uid() and a.can_edit and a.project_id::text=split_part(path,'/',1)))
$$;
revoke all on function public.media_editor(text) from public,anon;
grant execute on function public.media_editor(text) to authenticated;
create policy media_upload on storage.objects for insert to authenticated with check (
 bucket_id='unit-media' and public.media_editor(name)
 and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}\.(webp|mp4|webm)(\.thumb\.webp)?$');
create policy media_view on storage.objects for select to authenticated using (
 bucket_id='unit-media' and (public.media_editor(name) or exists(
 select 1 from public.project_media p where p.media @> array[regexp_replace(name,'\.thumb\.webp$','')])
 or exists(
 select 1 from public.units u where u.media @> array[regexp_replace(name,'\.thumb\.webp$','')]))
);
create policy media_cleanup on storage.objects for delete to authenticated using (
 bucket_id='unit-media' and public.media_editor(name) and not exists(
 select 1 from public.project_media p where p.media @> array[regexp_replace(name,'\.thumb\.webp$','')])
 and not exists(
 select 1 from public.units u where u.media @> array[regexp_replace(name,'\.thumb\.webp$','')])
);

-- Keep new units unassigned and available.
revoke insert on public.units from public,anon,authenticated;
grant insert(building_id,unit_number,type,floor,area_sqft,price,media) on public.units to authenticated;
create policy create_unit_scope on public.units as restrictive for insert to authenticated
 with check (public.is_admin() and price>0 and area_sqft>0 and length(trim(unit_number))>0
 and exists(select 1 from public.buildings b join public.map_project_access a on a.project_id=b.project_id
 where b.id=building_id and a.user_id=auth.uid() and a.can_edit));

create function public.validate_unit_media() returns trigger language plpgsql security definer set search_path='' as $$
declare project text; path text;
begin
 if cardinality(new.media)>14 or cardinality(new.media)<>(select count(distinct f) from unnest(new.media) f)
 or (select count(*) from unnest(new.media) f where f like '%.webp')>12
 or (select count(*) from unnest(new.media) f where f not like '%.webp')>2 then
  raise exception 'Choose up to 12 photos and 2 videos.';
 end if;
 if tg_table_name='project_media' then
  project:=auth.uid()::text;
 else
  select project_id::text into project from public.buildings where id=new.building_id;
 end if;
 foreach path in array new.media loop
  if split_part(path,'/',1)<>project or path !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}\.(webp|mp4|webm)$'
  or (select count(*) from storage.objects o where o.bucket_id='unit-media'
      and o.name in (path,path||'.thumb.webp'))<>2 then
   raise exception 'Media is missing or belongs to another project.';
  end if;
 end loop;
 return new;
end $$;
create trigger validate_unit_media before insert or update of media,building_id on public.units
 for each row execute function public.validate_unit_media();
create trigger validate_project_media before insert or update of media on public.project_media
 for each row execute function public.validate_unit_media();

create function public.create_inventory_project(title text,address text,city_name text,phase text,
 tower text,floors integer,files text[]) returns public.projects
 language plpgsql security definer set search_path='' as $$
declare result public.projects;
begin
 if not public.team_director() or floors is null or floors<1 or trim(title)='' or trim(tower)=''
 or trim(address)='' or trim(city_name)='' then raise exception 'Check project details and director access.'; end if;
 insert into public.projects(name,location,city,status,media_cover)
 values(title,address,city_name,phase,files[1]) returning * into result;
 insert into public.buildings(project_id,name,total_floors) values(result.id,tower,floors);
 insert into public.map_project_access(user_id,project_id,can_edit) values(auth.uid(),result.id,true);
 insert into public.project_media(id,media) values(result.id,files);
 return result;
end $$;
revoke all on function public.create_inventory_project(text,text,text,text,text,integer,text[]) from public,anon;
grant execute on function public.create_inventory_project(text,text,text,text,text,integer,text[]) to authenticated;

create function public.edit_listing_media(target uuid,expected timestamptz,title text,amount numeric,
 availability text,rep uuid,files text[]) returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.edit_listing(target,expected,title,amount,availability,rep);
 update public.units set media=files where id=target;
end $$;
revoke all on function public.edit_listing_media(uuid,timestamptz,text,numeric,text,uuid,text[]) from public,anon;
grant execute on function public.edit_listing_media(uuid,timestamptz,text,numeric,text,uuid,text[]) to authenticated;
notify pgrst,'reload schema';
commit;
