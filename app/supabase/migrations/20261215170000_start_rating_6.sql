-- Ocena startowa 6 zamiast 7 (decyzja właściciela 2026-12-15, wzorem FIFA): domyślna wartość, ocena publiczna przed 5 ocenionymi meczami
-- oraz przesunięcie już zapisanych wartości tak, jakby wszyscy zaczynali od 6.
-- Ocena krocząca to v' = 0,9 v + 0,1 średnia, a premia miesięczna jest stałym dodatkiem, więc start niższy o 1 obniża wartość
-- po k ocenionych meczach o dokładnie 0,9^k. Historia (value_after) przesuwa się o 0,9^(liczba meczów do danego wpisu).
alter table public.slm_player_ratings alter column value set default 6;

create or replace function slm_private.rating_public(p_user uuid)
 returns jsonb
 language sql
 stable
 set search_path to ''
as $function$
 select jsonb_build_object('user_id',p_user,
  'rating',case when coalesce(r.rated_matches,0)>=5 then round(r.value,2) else 6.00 end,
  'final',coalesce(r.rated_matches,0)>=5,'rated_matches',coalesce(r.rated_matches,0))
 from (select 1) one left join public.slm_player_ratings r on r.user_id=p_user;
$function$;

update public.slm_rating_history h
   set value_after=greatest(1,round(h.value_after-power(0.9::numeric,x.matches_so_far),3))
  from (select id,count(*) filter(where kind='match') over(partition by user_id order by created_at,id) matches_so_far
          from public.slm_rating_history) x
 where x.id=h.id;

update public.slm_player_ratings r
   set value=greatest(1,round(r.value-power(0.9::numeric,coalesce((select count(*) from public.slm_rating_history h where h.user_id=r.user_id and h.kind='match'),0)),3)),
       updated_at=clock_timestamp();
