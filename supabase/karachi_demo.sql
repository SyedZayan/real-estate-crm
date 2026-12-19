-- Append only. Deliberately stop on rerun. No edits to existing projects or leads.
begin;
do $$
declare
 director uuid; agent uuid; project uuid; tower uuid; unit uuid; buyer uuid;
 district text; kind text; intent text; amount numeric; beds int; sqft int; n int;
 districts text[]:=array['Clifton','DHA Phase 6','Gulshan-e-Iqbal','North Nazimabad','Gulistan-e-Johar','PECHS','Malir','Bahria Town Karachi','Federal B Area','Scheme 33'];
 latitudes numeric[]:=array[24.814,24.798,24.923,24.941,24.914,24.863,24.893,25.020,24.931,24.977];
 longitudes numeric[]:=array[67.032,67.063,67.094,67.043,67.130,67.061,67.193,67.318,67.067,67.135];
 names text[]:=array['Alina','Zain','Mahnoor','Saad','Hira','Talha','Dania','Hamza','Sana','Fahad','Noor','Ali','Sara','Taha','Hina','Ahmed','Ayesha','Rayan','Maryam','Arif'];
begin
 perform pg_advisory_xact_lock(14025);
 if exists(select from public.projects where name like 'Karachi Demo · %') then raise exception 'Demo already loaded'; end if;
 select id into director from public.profiles where role='admin' and lower(email)='zayanbricktx@gmail.com';
 if director is null then raise exception 'Expected director missing'; end if;
 select id into agent from public.profiles where role='sales_rep' and id='c807977c-fc9a-4841-bcbe-424f550c58a0';
 for i in 1..10 loop
  district:=districts[i];
  insert into public.projects(name,location,city,status,featured_image,description)
  values('Karachi Demo · '||district,district,'Karachi','Ready to Move','/karachi-demo.webp','Fictional test inventory. Approximate area only. Illustrative photo.') returning id into project;
  insert into public.buildings(project_id,name,total_floors) values(project,'Block '||chr(64+i),10) returning id into tower;
  insert into public.map_project_access values(director,project,true);
  if agent is not null then insert into public.map_project_access values(agent,project,false); end if;
  for j in 1..6 loop
   kind:=(array['Studio','1BHK','2BHK','3BHK','Villa','Penthouse'])[j];
   beds:=(array[0,1,2,3,4,4])[j]; sqft:=(array[480,710,1080,1570,2400,2850])[j]+i*10;
   intent:=case when j in (1,4) then 'Rent' else 'Sale' end;
   amount:=round(sqft*(case when intent='Rent' then 42 else 12000 end)*(1+case when i<=2 then 1.15 else (10-i)*0.04 end),-3);
   insert into public.units(building_id,unit_number,listing_name,type,floor,area_sqft,price,assigned_to)
   values(tower,'KHI-'||lpad(i::text,2,'0')||'0'||j,
   district||' · '||(array['Studio apartment','One-bedroom flat','Two-bedroom flat','Three-bedroom flat','Detached house','Rooftop penthouse'])[j],
   kind,(array[1,3,5,7,1,10])[j],sqft,amount,agent) returning id into unit;
   insert into public.unit_locations(unit_id,country,city,neighborhood,address,lng,lat,currency,purpose,bedrooms,bathrooms)
   values(unit,'Pakistan','Karachi',district,'Demo Block '||chr(64+i)||', '||district||', Karachi',
   longitudes[i]+(j-3)*0.0005,latitudes[i]+(j-3)*0.0003,'PKR',intent,beds,greatest(1,beds));
   if j in (3,4) then
    n:=(i-1)*2+j-2;
    insert into public.leads(first_name,last_name,phone,email,budget_min,budget_max,budget_currency,desired_city,locality,
    preferred_type,purpose,min_beds,min_baths,min_area,priority,stage,source,created_by,assigned_to)
    values(names[n],'Demo KHI','+1 202 555 01'||(50+n),'khi.demo.'||n||'@example.com',round(amount*0.8),round(amount*1.3),
    'PKR','Karachi',district,kind,intent,beds,1,sqft-100,(array['Hot','Warm','Cold'])[1+n%3],
    (array['New','Contacted','Site Visit','Interested','Negotiation'])[1+n%5],
    (array['Website','Referral','Walk-in','Social Media'])[1+n%4],director,coalesce(agent,director)) returning id into buyer;
    insert into public.lead_notes(lead_id,author_id,note,task_type,follow_up_date)
    values(buyer,director,'Demo only. Prepare a shortlist for '||district||'. No real client contact.',case when j=3 then 'Call' else 'Site visit' end,
    now()+(n-3)*interval '4 hours');
   end if;
  end loop;
 end loop;
end $$;
commit;
select (select count(*) from public.projects where name like 'Karachi Demo · %') demo_projects,
(select count(*) from public.units where unit_number like 'KHI-%' and listing_name like '% · %') demo_units,
(select count(*) from public.leads where last_name='Demo KHI') demo_leads,
(select count(*) from public.bookings) bookings;
