-- Motywacja do ocen (decyzje właściciela 2026-12-05): MVP obowiązkowe w ocenie, opóźnienie zapisów do 48 h przed meczem,
-- odznaka „Oko Trenera” (10 ocenionych meczów), gwizdek (4 z ostatnich 5), przypomnienie w aplikacji, zamiana pary w składach.
begin;
create table public.slm_motivation_config(
 singleton boolean primary key default true check(singleton),
 enabled_from timestamptz not null default clock_timestamp());
insert into public.slm_motivation_config default values;
create table public.slm_lineup_swaps(
 event_id uuid not null references public.slm_matches(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 entry_a uuid not null,entry_b uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(event_id,user_id));
create index slm_lineup_swaps_user_id_idx on public.slm_lineup_swaps(user_id);
create table public.slm_lineup_swap_locks(
 event_id uuid primary key references public.slm_matches(id) on delete cascade,
 locked_at timestamptz not null default clock_timestamp());
alter table public.slm_motivation_config enable row level security;
alter table public.slm_lineup_swaps enable row level security;
alter table public.slm_lineup_swap_locks enable row level security;
revoke all on public.slm_motivation_config,public.slm_lineup_swaps,public.slm_lineup_swap_locks from public,anon,authenticated;
grant select,insert,update,delete on public.slm_motivation_config,public.slm_lineup_swaps,public.slm_lineup_swap_locks to service_role;

-- Poprzedni (nieodwołany) mecz tej samej grupy.
create function slm_private.motivation_previous(p_event uuid) returns uuid
language sql stable security invoker set search_path='' as $$
 select p.id from public.slm_matches e join public.slm_matches p on p.group_id=e.group_id and p.id<>e.id
  and p.status<>'cancelled' and p.starts_at<e.starts_at
 where e.id=p_event order by p.starts_at desc,p.id desc limit 1;
$$;

-- Ocena „pełna”: głos MVP i oceny ponad połowy pozostałych zawodników.
create function slm_private.motivation_rated(p_event uuid,p_user uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.slm_match_votes v where v.event_id=p_event and v.voter_id=p_user and v.mvp_user is not null)
  and 2*(select count(*) from public.slm_match_ratings r where r.event_id=p_event and r.rater_id=p_user)
   >(select count(*) from slm_private.rating_participants(p_event) x where x.user_id<>p_user);
$$;

-- Od kiedy zawodnik bez głosu MVP może się zapisać; null = bez ograniczenia.
create function slm_private.motivation_signup_from(p_event uuid,p_user uuid) returns timestamptz
language sql stable security invoker set search_path='' as $$
 select e.starts_at-interval '48 hours' from public.slm_matches e
 join public.slm_matches p on p.id=slm_private.motivation_previous(e.id)
 where e.id=p_event and clock_timestamp()<e.starts_at-interval '48 hours'
  and p.starts_at+make_interval(mins=>p.duration_minutes)<=clock_timestamp()
  and p.starts_at+make_interval(mins=>p.duration_minutes)>(select enabled_from from public.slm_motivation_config)
  and exists(select 1 from slm_private.rating_participants(p.id) x where x.user_id=p_user)
  and (select count(*) from slm_private.rating_participants(p.id))>1
  and not exists(select 1 from public.slm_match_votes v where v.event_id=p.id and v.voter_id=p_user);
$$;

-- Gwizdek: pełna ocena w co najmniej 4 z 5 ostatnich własnych meczów (trwające okno bez głosu jeszcze się nie liczy).
create function slm_private.motivation_referee(p_user uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select count(*) filter(where t.rated)>=4 from (
  select slm_private.motivation_rated(m.id,p_user) rated from public.slm_matches m
  join public.slm_match_entries p on p.event_id=m.id and p.member_id=p_user and p.status='registered' and not p.absent
  where m.status<>'cancelled' and m.starts_at>=(select enabled_from from public.slm_rating_config)
   and m.starts_at+make_interval(mins=>m.duration_minutes)<=clock_timestamp()
   and (m.starts_at+make_interval(mins=>m.duration_minutes)+interval '48 hours'<=clock_timestamp()
    or exists(select 1 from public.slm_match_votes v where v.event_id=m.id and v.voter_id=p_user))
  order by m.starts_at desc,m.id desc limit 5) t;
$$;

do $patch$
declare d text; n text;
begin
 -- MVP jest częścią oceny (głos jest ostateczny, więc nie można go dosłać później).
 d:=pg_get_functiondef('public.slm_ratings_dispatch(uuid,uuid,text,jsonb)'::regprocedure);
 n:='insert into public.slm_match_votes(event_id,voter_id,mvp_user,action_team) values(e.id,p_user,mvp,team);';
 if (length(d)-length(replace(d,n,'')))/length(n)<>1 then raise exception 'motivation_rating_contract_changed';end if;
 execute replace(d,n,'if mvp is null and exists(select 1 from slm_private.rating_participants(e.id) x where x.user_id<>p_user) then raise exception ''mvp_required'';end if;'||E'\n  '||n);
 -- Odznaka SLM-RAT-001 „Oko Trenera”; liczą się też oceny oddane wcześniej.
 d:=pg_get_functiondef('slm_private.badge_progress(uuid)'::regprocedure);
 n:='end $function$';
 if (length(d)-length(replace(d,n,'')))/length(n)<>1 then raise exception 'motivation_badge_contract_changed';end if;
 execute replace(d,n,$blk$ b_group:=null;b_event:=null;b_code:='SLM-RAT-001';b_threshold:=10;
 select least(count(*),10)::integer into b_progress from public.slm_match_votes v
  where v.voter_id=p_user and slm_private.motivation_rated(v.event_id,p_user);
 return next;
end $function$$blk$);
end $patch$;

-- Opóźnienie zapisów: własny nowy zapis, rezerwa lub gość. Dopisanie przez administratora nie jest ograniczone.
alter function public.slm_matches_dispatch(uuid,uuid,text,jsonb) set schema slm_private;
alter function slm_private.slm_matches_dispatch(uuid,uuid,text,jsonb) rename to matches_dispatch_notify;
create function public.slm_matches_dispatch(p_user uuid,p_session uuid,p_action text,p_body jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare ev uuid;
begin
 if p_action in ('join','reserve','guest') and coalesce(nullif(p_body->>'user_id',''),p_user::text)=p_user::text then
  perform pg_advisory_xact_lock(20261014,1);
  if not slm_private.session_valid(p_user,p_session,false) then raise exception 'session_invalid';end if;
  ev:=nullif(p_body->>'event_id','')::uuid;
  if slm_private.motivation_signup_from(ev,p_user) is not null and (p_action='guest' or not exists(
    select 1 from public.slm_match_entries x where x.event_id=ev and x.member_id=p_user and x.status in ('registered','reserve'))) then
   raise exception 'mvp_delay';
  end if;
 end if;
 return slm_private.matches_dispatch_notify(p_user,p_session,p_action,p_body);
end $$;

create function public.slm_motivation_dispatch(p_user uuid,p_session uuid,p_action text,p_body jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare e public.slm_matches; l public.slm_match_lineups; ea uuid; eb uuid; admin boolean; locked boolean; used boolean; rated boolean; registered boolean;
begin
 perform pg_advisory_xact_lock(20261014,1);
 perform 1 from public.slm_account_security where user_id=p_user for share;
 if not slm_private.session_valid(p_user,p_session,false) then raise exception 'session_invalid';end if;
 if p_action is null or p_action not in ('overview','event','swap','lock') then raise exception 'invalid_action';end if;
 if jsonb_typeof(p_body) is distinct from 'object' then raise exception 'invalid_input';end if;

 if p_action='overview' then
  return jsonb_build_object(
   'referees',(select coalesce(jsonb_agg(u.user_id),'[]'::jsonb) from (select distinct theirs.user_id
     from public.slm_group_members mine join public.slm_group_members theirs on theirs.group_id=mine.group_id
     join public.slm_groups g on g.id=mine.group_id and not g.archived where mine.user_id=p_user) u
    where slm_private.motivation_referee(u.user_id)),
   'pending',(select coalesce(jsonb_agg(jsonb_build_object('event_id',m.id,'name',m.name,
      'closes_at',m.starts_at+make_interval(mins=>m.duration_minutes)+interval '48 hours',
      'voted',(select count(*) from public.slm_match_votes v where v.event_id=m.id),
      'participants',(select count(*) from slm_private.rating_participants(m.id))) order by m.starts_at),'[]'::jsonb)
    from public.slm_matches m join public.slm_group_members gm on gm.group_id=m.group_id and gm.user_id=p_user
    where m.status<>'cancelled' and m.starts_at>=(select enabled_from from public.slm_rating_config)
     and clock_timestamp()>=m.starts_at+make_interval(mins=>m.duration_minutes)
     and clock_timestamp()<m.starts_at+make_interval(mins=>m.duration_minutes)+interval '48 hours'
     and not exists(select 1 from public.slm_match_rating_state s where s.event_id=m.id and s.finalized_at is not null)
     and exists(select 1 from slm_private.rating_participants(m.id) x where x.user_id=p_user)
     and (select count(*) from slm_private.rating_participants(m.id))>1
     and not exists(select 1 from public.slm_match_votes v where v.event_id=m.id and v.voter_id=p_user)));
 end if;

 if jsonb_typeof(p_body->'event_id') is distinct from 'string' then raise exception 'invalid_input';end if;
 select * into e from public.slm_matches where id=(p_body->>'event_id')::uuid for update;
 if not found then raise exception 'not_found';end if;
 perform 1 from public.slm_group_members where group_id=e.group_id and user_id=p_user for share;
 if not found then raise exception 'not_found';end if;
 admin:=exists(select 1 from public.slm_groups g where g.id=e.group_id and g.admin_id=p_user and not g.archived);

 if p_action='lock' then
  if not admin then raise exception 'forbidden';end if;
  if jsonb_typeof(p_body->'locked') is distinct from 'boolean' then raise exception 'invalid_input';end if;
  if (p_body->>'locked')::boolean then insert into public.slm_lineup_swap_locks(event_id) values(e.id) on conflict do nothing;
  else delete from public.slm_lineup_swap_locks where event_id=e.id;end if;
 end if;

 select * into l from public.slm_match_lineups where event_id=e.id for update;
 locked:=exists(select 1 from public.slm_lineup_swap_locks where event_id=e.id);
 used:=exists(select 1 from public.slm_lineup_swaps where event_id=e.id and user_id=p_user);
 rated:=coalesce(slm_private.motivation_rated(slm_private.motivation_previous(e.id),p_user),false);
 registered:=exists(select 1 from public.slm_match_entries where event_id=e.id and member_id=p_user and status='registered');

 if p_action='swap' then
  if e.status<>'scheduled' or clock_timestamp()>=e.starts_at-interval '2 hours' then raise exception 'swap_closed';end if;
  if locked then raise exception 'swap_locked';end if;
  if not(registered and rated) then raise exception 'forbidden';end if;
  if used then raise exception 'swap_used';end if;
  if jsonb_typeof(p_body->'entry_a') is distinct from 'string' or jsonb_typeof(p_body->'entry_b') is distinct from 'string'
   or jsonb_typeof(p_body->'expected_version') is distinct from 'number' or (p_body->>'expected_version')!~'^[0-9]{1,18}$' then raise exception 'invalid_input';end if;
  ea:=(p_body->>'entry_a')::uuid;eb:=(p_body->>'entry_b')::uuid;
  if l.event_id is null or l.version<>(p_body->>'expected_version')::bigint then raise exception 'lineup_version_conflict';end if;
  if not coalesce(ea=any(l.team_a) and eb=any(l.team_b),false)
   or (select count(*) from public.slm_match_entries where event_id=e.id and id in (ea,eb) and status='registered')<>2 then raise exception 'lineup_invalid_assignment';end if;
  update public.slm_match_lineups set
   team_a=(select array_agg(x order by x) from unnest(array_append(array_remove(l.team_a,ea),eb)) x),
   team_b=(select array_agg(x order by x) from unnest(array_append(array_remove(l.team_b,eb),ea)) x),
   version=l.version+1,updated_by=p_user,updated_at=clock_timestamp(),actor_type='manual' where event_id=e.id returning * into l;
  insert into public.slm_lineup_swaps(event_id,user_id,entry_a,entry_b) values(e.id,p_user,ea,eb);
  used:=true;
 end if;

 return jsonb_build_object('event_id',e.id,'signup_from',slm_private.motivation_signup_from(e.id,p_user),
  'swap',jsonb_build_object('version',coalesce(l.version,0),'locked',locked,'used',used,'can_lock',admin,
   'deadline',e.starts_at-interval '2 hours',
   'allowed',e.status='scheduled' and clock_timestamp()<e.starts_at-interval '2 hours' and not locked and not used and registered and rated and l.event_id is not null,
   'history',(select coalesce(jsonb_agg(jsonb_build_object('at',s.created_at,'entry_a',s.entry_a,'entry_b',s.entry_b,
      'display_name',coalesce(slm_private.profile_display_name(p_user,s.user_id,e.group_id),slm_private.public_player_name(s.user_id),'Zawodnik'))
      order by s.created_at),'[]'::jsonb) from public.slm_lineup_swaps s where s.event_id=e.id)));
end $$;

revoke all on function slm_private.motivation_previous(uuid),slm_private.motivation_rated(uuid,uuid),slm_private.motivation_signup_from(uuid,uuid),
 slm_private.motivation_referee(uuid),slm_private.matches_dispatch_notify(uuid,uuid,text,jsonb),public.slm_matches_dispatch(uuid,uuid,text,jsonb),
 public.slm_motivation_dispatch(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function slm_private.motivation_previous(uuid),slm_private.motivation_rated(uuid,uuid),slm_private.motivation_signup_from(uuid,uuid),
 slm_private.motivation_referee(uuid),slm_private.matches_dispatch_notify(uuid,uuid,text,jsonb),public.slm_matches_dispatch(uuid,uuid,text,jsonb),
 public.slm_motivation_dispatch(uuid,uuid,text,jsonb) to service_role;
commit;
