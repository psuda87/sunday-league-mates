-- Fix: badges_jubilee() nie może czytać auth.users jako SECURITY INVOKER (service_role nie ma tam SELECT,
-- co dawało 403 w każdym badges_player). Kontrola konta przez public.slm_account_security, jak w badges_debut().
-- Odzwierciedla migrację zastosowaną na Cloud (badges_jubilee_no_auth_users).
do $fix$
declare definition text; needle text:='exists(select 1 from auth.users au where au.id=p.member_id)'; replacement text:='exists(select 1 from public.slm_account_security au where au.user_id=p.member_id)';
begin
 definition:=pg_get_functiondef('slm_private.badges_jubilee()'::regprocedure);
 if position(replacement in definition)>0 and position(needle in definition)=0 then return; end if;
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'badges_jubilee_contract_changed'; end if;
 execute replace(definition,needle,replacement);
end $fix$;
