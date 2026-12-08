import { useCallback, useEffect, useState } from 'react';
import type { SessionManager } from '../auth/sessionManager';
import { AccountError } from '../auth/api';
import type { MatchEntry } from '../events/premiumContracts';
import './motivation.css';

interface State { event_id: string; signup_from: string | null; swap: { version: number; deadline: string; allowed: boolean } }
export const when = (iso: string) => new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Stan motywacji dla meczu: opóźnienie zapisów oraz jedna zamiana pary dla zawodnika, który ocenił poprzedni mecz. */
export function useMotivation(manager: SessionManager | undefined, eventId: string, enabled: boolean, refreshKey: string | number) {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const run = useCallback(async (action: string, body: Record<string, unknown> = {}) => {
    if (!manager) return false;
    setBusy(true); setError('');
    try {
      const next = await manager.call<unknown>(action, { event_id: eventId, ...body }) as State | null;
      if (!next?.swap || next.event_id !== eventId) return false;
      setState(next);
      return true;
    } catch (e) {
      if (action !== 'motivation_event') setError(e instanceof AccountError ? e.message : 'Nie udało się wykonać operacji.');
      return false;
    } finally { setBusy(false); }
  }, [manager, eventId]);
  useEffect(() => { if (enabled) void run('motivation_event'); }, [run, enabled, refreshKey]);
  const swap = useCallback((entryA: string, entryB: string) => run('motivation_swap', { entry_a: entryA, entry_b: entryB, expected_version: state?.swap.version }), [run, state]);
  return { state, busy, error, swap };
}

/** Informacja o opóźnieniu zapisów (zakładka Uczestnicy). */
export default function MatchMotivation({ manager, eventId, participants }: { manager: SessionManager; eventId: string; participants: MatchEntry[] }) {
  const roster = participants.map(p => `${p.id}:${p.status}`).join('|');
  const { state } = useMotivation(manager, eventId, true, roster);
  if (!state?.signup_from) return null;
  return <p role="status" className="slm-notice">Brakuje Twojego głosu na MVP poprzedniego meczu. Zapisy dla Ciebie od {when(state.signup_from)}. Jeśli głosowanie jeszcze trwa, zagłosuj, aby odblokować zapis od razu.</p>;
}
