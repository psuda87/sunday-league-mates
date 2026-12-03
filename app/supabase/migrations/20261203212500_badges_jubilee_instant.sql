-- SLM-JUB-002 „Jubileusz 2 lata” to odznaka za udział: przyznawana od razu po zakończeniu jubileuszowego meczu
-- (grupa „Czwartkowy Baloon”, 2026-12-03 Europe/Warsaw), bez czekania na finalizację okna ocen — tak jak debiutant.
create or replace function slm_private.badges_jubilee() returns integer
language plpgsql security invoker set search_path='' as $$
declare k integer;
begin
 insert into public.slm_badges(user_id,code,group_id,season,source_event_id)
 select distinct on (p.member_id) p.member_id,'SLM-JUB-002','4dafc6b9-4377-415a-9dfc-b3e1f3fc0a39'::uuid,null::integer,e.id
 from public.slm_matches e
 join public.slm_match_entries p on p.event_id=e.id and p.member_id is not null and p.status='registered' and not p.absent
 where e.group_id='4dafc6b9-4377-415a-9dfc-b3e1f3fc0a39'::uuid and e.status<>'cancelled'
  and (e.starts_at at time zone 'Europe/Warsaw')::date=date '2026-12-03'
  and e.starts_at+make_interval(mins=>e.duration_minutes)<=clock_timestamp()
  and exists(select 1 from auth.users au where au.id=p.member_id)
 order by p.member_id,e.starts_at,e.id
 on conflict on constraint slm_badges_once do nothing;
 get diagnostics k=row_count;
 return k;
end $$;
revoke all on function slm_private.badges_jubilee() from public,anon,authenticated;
grant execute on function slm_private.badges_jubilee() to service_role;

do $patch$
declare definition text;needle text:=E'\n perform slm_private.badges_debut();';
begin
 select pg_get_functiondef('slm_private.badges_settle()'::regprocedure) into definition;
 if position('badges_jubilee' in definition)>0 then return;end if;
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'badges_settle_contract_changed';end if;
 execute replace(definition,needle,needle||E'\n perform slm_private.badges_jubilee();');
end $patch$;

select slm_private.badges_jubilee();
