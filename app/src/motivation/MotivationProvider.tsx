import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { SessionManager } from '../auth/sessionManager';
import './motivation.css';

export interface PendingBallot { event_id: string; name: string; closes_at: string; voted: number; participants: number }
const Referees = createContext<ReadonlySet<string>>(new Set());
const Refresh = createContext<() => void>(() => {});

const when = (iso: string) => new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', weekday: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Gwizdki sędziów i przypomnienie o zaległej ocenie. Błąd lub starszy backend: nic się nie pokazuje. */
export function MotivationProvider({ manager, userId, onRate, children }: { manager: SessionManager; userId: string; onRate: (eventId: string) => void; children: ReactNode }) {
  const auth = useSyncExternalStore(manager.subscribe, manager.getSnapshot);
  const ready = auth?.phase === 'ready' && auth.session?.user_id === userId;
  const [referees, setReferees] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<PendingBallot[]>([]);
  const [dismissed, setDismissed] = useState(false);
  const refresh = useCallback(() => {
    if (!ready) return;
    Promise.resolve(manager.call<unknown>('motivation_overview')).then(raw => {
      const data = raw as { referees?: unknown; pending?: unknown } | null;
      if (!data || !Array.isArray(data.referees) || !Array.isArray(data.pending)) return;
      setReferees(new Set(data.referees as string[]));
      setPending(data.pending as PendingBallot[]);
    }).catch(() => {});
  }, [manager, ready]);
  useEffect(() => { setReferees(new Set()); setPending([]); setDismissed(false); refresh(); }, [userId, refresh]);
  const first = pending[0];
  return <Refresh.Provider value={refresh}><Referees.Provider value={referees}>
    {children}
    {first && !dismissed && <div className="slm-join-dialog-backdrop slm-rate-reminder">
      <div role="alertdialog" aria-modal="true" aria-labelledby="slm-rate-title" className="slm-join-dialog">
        <h2 id="slm-rate-title">Oceń mecz i wybierz MVP</h2>
        <p><strong>{first.name || 'Mecz'}</strong><br />Zagłosowało {first.voted} z {first.participants}. Czas do: {when(first.closes_at)}.</p>
        <p>Bez Twojego głosu na następny mecz zapiszesz się dopiero 48 h przed nim. Oceny są w zakładce „Oceny”.</p>
        <div className="slm-join-dialog-actions">
          <button type="button" onClick={() => setDismissed(true)}>Później</button>
          <button type="button" onClick={() => { setDismissed(true); onRate(first.event_id); }}>Oceń teraz</button>
        </div>
      </div>
    </div>}
  </Referees.Provider></Refresh.Provider>;
}

export const useMotivationRefresh = (): (() => void) => useContext(Refresh);

/** Mała ikonka gwizdka przy zawodniku, który regularnie ocenia. */
export function RefereeTag({ userId }: { userId?: string | null }) {
  const referees = useContext(Referees);
  if (!userId || !referees.has(userId)) return null;
  return <span className="slm-referee-tag" role="img" aria-label="Sędzia: regularnie ocenia" title="Sędzia: regularnie ocenia">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h11l7-3v5l-4 1.5A6 6 0 1 1 3 12z" /><circle cx="10" cy="14" r="2.2" /></svg>
  </span>;
}
