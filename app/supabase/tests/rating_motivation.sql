-- Disposable scratch database only. Motivation: required MVP, signup delay, referee badge/whistle, pair swap.
begin;
set local lock_timeout='2s';
set local statement_timeout='60s';
create temp table rid(k text primary key,id uuid not null default gen_random_uuid());
insert into rid(k) select unnest(array['u1','u2','u3','u4','u5','u6','s1','s2','s3','s4','s5','s6','group','other','future','m1','m2','m3','m4','old']);
create function pg_temp.tid(key text) returns uuid language sql as $$select id from rid where k=key$$;
create function pg_temp.verify(ok boolean,label text) returns void language plpgsql as $$begin
 if ok is distinct from true then raise exception 'FAIL %',label;end if;
end $$;
-- Matches live in the previous calendar month so the monthly bonus can settle.
create function pg_temp.base() returns timestamptz language sql as $$select date_trunc('month',clock_timestamp())-interval '20 days'$$;
do $$declare i integer;u uuid;s uuid;g uuid:=pg_temp.tid('group');begin
 for i in 1..6 loop
  u:=pg_temp.tid('u'||i);s:=pg_temp.tid('s'||i);
  insert into auth.users(id,email) values(u,u::text||'@fixture.invalid');
  perform public.slm_account_provision(u,'Rate_'||substr(replace(u::text,'-',''),1,12),null,u::text||'@fixture.invalid',null,null,false);
  update public.slm_account_security set must_change_password=false where user_id=u;
  insert into auth.sessions(id,user_id) values(s,u);perform public.slm_account_accept_session(u,s,1);
  insert into public.slm_player_profiles(user_id,nickname) values(u,'Rater '||i);
 end loop;
 insert into public.slm_groups(id,name,admin_id) values(g,'Rating synthetic',pg_temp.tid('u1')),(pg_temp.tid('other'),'Rating other',pg_temp.tid('u6'));
 insert into public.slm_group_members(group_id,user_id) select g,id from rid where k in ('u1','u2','u3','u4','u5');
 insert into public.slm_group_members(group_id,user_id) values(pg_temp.tid('other'),pg_temp.tid('u6'));
 update public.slm_rating_config set enabled_from=pg_temp.base()-interval '1 day';
end $$;
create function pg_temp.mk(key text,starts timestamptz,team_a text[],team_b text[]) returns void language plpgsql as $$
declare ids_a uuid[];ids_b uuid[];begin
 insert into public.slm_matches(id,group_id,created_by,name,visibility,starts_at,location,duration_minutes,capacity,cost_cents,minimum_players)
  values(pg_temp.tid(key),pg_temp.tid('group'),pg_temp.tid('u1'),'Rating '||key,'private',starts,'Fixture',90,15,0,1);
 with ins as (insert into public.slm_match_entries(event_id,member_id,responsible_user_id,status)
   select pg_temp.tid(key),pg_temp.tid(x),pg_temp.tid(x),'registered' from unnest(team_a) x returning id) select array_agg(id) into ids_a from ins;
 with ins as (insert into public.slm_match_entries(event_id,member_id,responsible_user_id,status)
   select pg_temp.tid(key),pg_temp.tid(x),pg_temp.tid(x),'registered' from unnest(team_b) x returning id) select array_agg(id) into ids_b from ins;
 insert into public.slm_match_lineups(event_id,version,team_a,team_b,roster_version,updated_by) values(pg_temp.tid(key),1,ids_a,ids_b,'fixture',pg_temp.tid('u1'));
end $$;
create function pg_temp.call(actor integer,action text,body jsonb default '{}') returns jsonb language sql as $$
 select public.slm_ratings_dispatch(pg_temp.tid('u'||actor),pg_temp.tid('s'||actor),action,body);
$$;
create function pg_temp.ev(key text,extra jsonb default '{}') returns jsonb language sql as $$select jsonb_build_object('event_id',pg_temp.tid(key))||extra$$;
create function pg_temp.fails(actor integer,action text,body jsonb,expected text) returns boolean language plpgsql as $$begin
 perform pg_temp.call(actor,action,body);return false;exception when others then return sqlerrm=expected;
end $$;
grant select on rid to service_role;
grant select,update on public.slm_rating_config to service_role;

create function pg_temp.m(actor integer,action text,body jsonb default '{}') returns jsonb language sql as $$
 select public.slm_motivation_dispatch(pg_temp.tid('u'||actor),pg_temp.tid('s'||actor),action,body);
$$;
grant select,update on public.slm_motivation_config to service_role;
set local role service_role;
do $$declare s jsonb;v bigint;a uuid;b uuid;u1 uuid:=pg_temp.tid('u1');u2 uuid:=pg_temp.tid('u2');u3 uuid:=pg_temp.tid('u3');
begin
 update public.slm_motivation_config set enabled_from=pg_temp.base()-interval '1 day';
 perform pg_temp.mk('m1',clock_timestamp()-interval '3 hours',array['u1','u2'],array['u3','u4']);
 perform pg_temp.mk('future',clock_timestamp()+interval '5 days',array['u1','u2'],array['u3','u4']);
 perform pg_temp.verify(jsonb_array_length(pg_temp.m(1,'overview')->'pending')=1,'pending ballot listed');
 perform pg_temp.verify(pg_temp.fails(1,'rate',pg_temp.ev('m1',jsonb_build_object('ratings',jsonb_build_object(u2,8))),'mvp_required'),'MVP required');
 perform pg_temp.verify(slm_private.motivation_signup_from(pg_temp.tid('future'),u1) is not null,'delayed before voting');
 perform pg_temp.verify(slm_private.motivation_signup_from(pg_temp.tid('future'),pg_temp.tid('u5')) is null,'absent from previous match: no delay');
 begin
  perform public.slm_matches_dispatch(u1,pg_temp.tid('s1'),'guest',pg_temp.ev('future','{"guest_name":"G"}'));
  raise exception 'not_blocked';
 exception when others then perform pg_temp.verify(sqlerrm='mvp_delay','guest blocked: '||sqlerrm);end;
 perform pg_temp.verify(not(pg_temp.m(1,'event',pg_temp.ev('future'))->'swap'->>'allowed')::boolean,'no swap without rating');
 perform pg_temp.call(1,'rate',pg_temp.ev('m1',jsonb_build_object('ratings',jsonb_build_object(u2,8,u3,7),'mvp_user',u2)));
 perform pg_temp.call(2,'rate',pg_temp.ev('m1',jsonb_build_object('ratings',jsonb_build_object(u1,8),'mvp_user',u1)));
 perform pg_temp.verify(not slm_private.motivation_rated(pg_temp.tid('m1'),u2),'one of three is not more than half');
 perform pg_temp.verify(slm_private.motivation_signup_from(pg_temp.tid('future'),u1) is null,'voting lifts delay');
 perform pg_temp.verify(jsonb_array_length(pg_temp.m(1,'overview')->'pending')=0,'nothing pending after vote');
 perform pg_temp.verify(not slm_private.motivation_referee(u1),'one rated match is not enough for whistle');
 perform pg_temp.verify((select b_progress from slm_private.badge_progress(u1) where b_code='SLM-RAT-001')=1,'badge progress');
 s:=pg_temp.m(1,'event',pg_temp.ev('future'));
 perform pg_temp.verify((s->'swap'->>'allowed')::boolean,'rater may swap');
 select team_a[1],team_b[1],version into a,b,v from public.slm_match_lineups where event_id=pg_temp.tid('future');
 s:=pg_temp.m(1,'swap',pg_temp.ev('future',jsonb_build_object('entry_a',a,'entry_b',b,'expected_version',v)));
 perform pg_temp.verify((s->'swap'->>'used')::boolean and jsonb_array_length(s->'swap'->'history')=1,'swap recorded');
 perform pg_temp.verify((select b=any(team_a) and a=any(team_b) and cardinality(team_a)=2 from public.slm_match_lineups where event_id=pg_temp.tid('future')),'pair exchanged');
 begin perform pg_temp.m(1,'swap',pg_temp.ev('future',jsonb_build_object('entry_a',b,'entry_b',a,'expected_version',v+1)));raise exception 'no';
 exception when others then perform pg_temp.verify(sqlerrm='swap_used','one swap: '||sqlerrm);end;
 begin perform pg_temp.m(2,'lock',pg_temp.ev('future','{"locked":true}'));raise exception 'no';
 exception when others then perform pg_temp.verify(sqlerrm='forbidden','only admin locks: '||sqlerrm);end;
 s:=pg_temp.m(1,'lock',pg_temp.ev('future','{"locked":true}'));
 perform pg_temp.verify((s->'swap'->>'locked')::boolean,'admin locks');
end $$;
select 'PASS motivation';
rollback;
