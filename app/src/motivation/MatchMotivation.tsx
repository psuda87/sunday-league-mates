import { useCallback, useEffect, useState } from 'react';
import type { SessionManager } from '../auth/sessionManager';
import { AccountError } from '../auth/api';
import type { MatchEntry } from '../events/premiumContracts';
import './motivation.css';

interface State {
  event_id: string; signup_from: string | null;
  swap: { version: number; locked: boolean; used: boolean; can_lock: boolean; deadline: string; allowed: boolean; history: { at: string; entry_a: string; entry_b: string; display_name: string }[] };
}
const when = (iso: string) => new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Informacja o opóźnieniu zapisów oraz zamiana jednej pary przez zawodnika, który ocenił poprzedni mecz. */
export default function MatchMotivation({ manager, eventId, participants, onChanged }: { manager: SessionManager; eventId: string; participants: MatchEntry[]; onChanged: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [a, setA] = useState(''), [b, setB] = useState('');
  const [teams, setTeams] = useState<{ team_a: string[]; team_b: string[] }>({ team_a: [], team_b: [] });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const run = useCallback(async (action: string, body: Record<string, unknown> = {}) => {
    setBusy(true); setError('');
    try {
      const next = await manager.call<unknown>(action, { event_id: eventId, ...body }) as State | null;
      if (!next?.swap || next.event_id !== eventId) return false;
      setState(next);
      if (next.swap.allowed) {
        const lineup = await manager.call<unknown>('lineups_get', { event_id: eventId }) as { team_a?: string[]; team_b?: string[] };
        setTeams({ team_a: lineup?.team_a ?? [], team_b: lineup?.team_b ?? [] });
      }
      return true;
    } catch (e) {
      if (action !== 'motivation_event') setError(e instanceof AccountError ? e.message : 'Nie udało się wykonać operacji.');
      return false;
    } finally { setBusy(false); }
  }, [manager, eventId]);
  // Ponowny odczyt po zmianie listy uczestników (zapis, wycofanie).
  const roster = participants.map(p => `${p.id}:${p.status}`).join('|');
  useEffect(() => { void run('motivation_event'); }, [run, roster]);
  if (!state) return null;
  const { swap } = state;
  const name = (id: string) => participants.find(p => p.id === id)?.display_name ?? 'Zawodnik';
  const options = (ids: string[]) => ids.filter(id => participants.some(p => p.id === id && p.status === 'registered')).map(id => <option key={id} value={id}>{name(id)}</option>);
  return <>
    {state.signup_from && <p role="status" className="slm-notice">Brakuje Twojego głosu na MVP poprzedniego meczu. Zapisy dla Ciebie od {when(state.signup_from)}. Jeśli głosowanie jeszcze trwa, zagłosuj, aby odblokować zapis od razu.</p>}
    {(swap.allowed || swap.can_lock || swap.history.length > 0) && <section className="slm-panel slm-swap">
      <h3>Zamiana w składach</h3>
      {swap.allowed && <>
        <p>Dziękujemy za ocenę! Masz jedną zamianę pary, do {when(swap.deadline)}.</p>
        <label>Z drużyny A<select value={a} onChange={e => setA(e.target.value)}><option value="">Wybierz</option>{options(teams.team_a)}</select></label>
        <label>Z drużyny B<select value={b} onChange={e => setB(e.target.value)}><option value="">Wybierz</option>{options(teams.team_b)}</select></label>
        <button type="button" disabled={busy || !a || !b} onClick={() => void run('motivation_swap', { entry_a: a, entry_b: b, expected_version: swap.version }).then(done => { if (done) { setA(''); setB(''); onChanged(); } })}>Zamień</button>
      </>}
      {swap.used && <p>Twoja zamiana w tym meczu została wykorzystana.</p>}
      {swap.locked && <p>Zamiany zablokowane przez administratora.</p>}
      {swap.history.map(h => <p key={h.at}>{h.display_name}: {name(h.entry_a)} ⇄ {name(h.entry_b)} ({when(h.at)})</p>)}
      {swap.can_lock && <button type="button" disabled={busy} onClick={() => void run('motivation_lock', { locked: !swap.locked })}>{swap.locked ? 'Odblokuj zamiany' : 'Zablokuj zamiany'}</button>}
      {error && <p role="alert" className="slm-error">{error}</p>}
    </section>}
  </>;
}
