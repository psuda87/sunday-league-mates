-- Asysty wycofane z aplikacji (decyzja właściciela 2026-12-11): premia miesięczna liczy już tylko gole (waga 0,12 bez zmian).
-- Historyczne wartości assists zostają w tabelach; interfejs wysyła assists=0, więc kolumna nie rośnie. Bez zmian schematu.
create or replace function slm_private.rating_settle() returns void
language plpgsql security invoker set search_path='' as $$
declare since timestamptz; r record; this_month date; before numeric; after numeric; extra numeric;
begin
 select enabled_from into since from public.slm_rating_config;
 for r in select e.id from public.slm_matches e
   where e.status<>'cancelled' and e.starts_at>=since
    and e.starts_at+make_interval(mins=>e.duration_minutes)+interval '48 hours'<=clock_timestamp()
    and not exists(select 1 from public.slm_match_rating_state s where s.event_id=e.id and s.finalized_at is not null)
   order by e.starts_at,e.id loop
  perform slm_private.rating_finalize(r.id);
 end loop;
 this_month:=date_trunc('month',clock_timestamp() at time zone 'Europe/Warsaw')::date;
 for r in select t.* from public.slm_rating_months t where t.settled_at is null and t.month<this_month
   and not exists(select 1 from public.slm_matches e where e.status<>'cancelled' and e.starts_at>=since
    and date_trunc('month',e.starts_at at time zone 'Europe/Warsaw')::date=t.month
    and not exists(select 1 from public.slm_match_rating_state s where s.event_id=e.id and s.finalized_at is not null))
   order by t.month,t.user_id loop
  -- Monthly bonus, at most +0.6: MVP 0.30, goals 0.12, action of the match 0.10, attendance 0.08.
  extra:=case when r.played<1 then 0 else round(
   0.30*least(1,r.mvp_units/(r.played*0.5))
   +0.12*(1-exp(-(r.goals::numeric/r.played)/4))
   +0.10*least(1,r.action_wins::numeric/r.played)
   +case when r.signed+r.reserve>=2 then 0.08*least(1,(r.played+r.reserve)::numeric/(r.signed+r.reserve)) else 0 end,3) end;
  extra:=least(0.6,greatest(0,extra));
  if extra>0 then
   insert into public.slm_player_ratings(user_id) values(r.user_id) on conflict(user_id) do nothing;
   select value into before from public.slm_player_ratings where user_id=r.user_id for update;
   after:=least(10,before+extra);
   update public.slm_player_ratings set value=after,updated_at=clock_timestamp() where user_id=r.user_id;
   insert into public.slm_rating_history(user_id,kind,month,delta,value_after) values(r.user_id,'bonus',r.month,after-before,after);
  end if;
  update public.slm_rating_months set bonus=extra,settled_at=clock_timestamp() where user_id=r.user_id and month=r.month;
 end loop;
end $$;
