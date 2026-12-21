import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { SessionManager } from '../auth/sessionManager';
import { MvpGoldProvider } from './mvpGold';
import { playerRating, ratingOverview } from './ratingContracts';
import type { PlayerRating } from './ratingContracts';

type Listener = () => void;
const noop = () => {};
const noSession = () => null;
const noSubscription = () => noop;

// Jedna sesja ma własne dane i odczyty w toku. Odpowiedź dla jednego gracza
// powiadamia tylko jego kartę, gwiazdki i statystyki, bez kopiowania całej mapy.
function createRatings(manager: SessionManager, userId: string, onGold: (ids: string[]) => void) {
  const ratings = new Map<string, PlayerRating>();
  const listeners = new Map<string, Set<Listener>>();
  const asked = new Set<string>(), loading = new Set<string>();
  let closed = false, overviewBusy = false, overviewAgain = false;

  function subscribe(id: string, notify: Listener) {
    const group = listeners.get(id) ?? new Set<Listener>();
    listeners.set(id, group);
    group.add(notify);
    return () => {
      group.delete(notify);
      if (!group.size) listeners.delete(id);
    };
  }

  function publish(rating: PlayerRating) {
    ratings.set(rating.user_id, rating);
    listeners.get(rating.user_id)?.forEach(notify => notify());
  }

  // Zapis w czasie pobierania wymaga kolejnego odczytu. Samo otwarcie
  // profilu może skorzystać z odczytu, który już trwa.
  function refresh(afterWrite = true) {
    if (closed) return;
    if (overviewBusy) { if (afterWrite) overviewAgain = true; return; }
    overviewBusy = true;
    manager.call<unknown>('ratings_overview').then(raw => {
      if (closed) return;
      const overview = ratingOverview(raw);
      if (overview.me.user_id !== userId) return;
      onGold(overview.gold);
      publish(overview.me);
    }).catch(() => {}).finally(() => {
      overviewBusy = false;
      if (overviewAgain) { overviewAgain = false; refresh(); }
    });
  }

  // Lista pobiera zawodnika raz na sesję, profil ponawia odczyt przy otwarciu.
  function want(id: string, fresh: boolean) {
    if (closed) return;
    if (id === userId) { if (fresh) refresh(false); return; }
    if (loading.has(id) || (asked.has(id) && !fresh)) return;
    asked.add(id);
    loading.add(id);
    manager.call<unknown>('ratings_player', { user_id: id }).then(raw => {
      if (closed) return;
      const rating = playerRating(raw);
      if (rating.user_id === id) publish(rating);
    }).catch(() => {}).finally(() => loading.delete(id));
  }

  return {
    manager, userId, subscribe, want, refresh,
    get: (id: string) => ratings.get(id),
    close: () => { closed = true; },
  };
}

const RatingsContext = createContext<ReturnType<typeof createRatings> | null>(null);
const AvailableContext = createContext(false);

export function RatingProvider({ manager, userId, children }: { manager?: SessionManager; userId?: string; children: ReactNode }) {
  const auth = useSyncExternalStore(manager?.subscribe ?? noSubscription, manager?.getSnapshot ?? noSession);
  const ready = auth?.phase === 'ready' && auth.session?.user_id === userId;
  const [session, setSession] = useState<ReturnType<typeof createRatings> | null>(null);
  // Brak odpowiedzi serwera oznacza, że ekrany ocen pozostają ukryte.
  const [gold, setGold] = useState<readonly string[]>();

  useEffect(() => {
    setGold(undefined);
    if (!ready || !manager || !userId) { setSession(null); return; }
    const next = createRatings(manager, userId, ids => {
      setGold(prev => prev?.length === ids.length && prev.every((id, i) => id === ids[i]) ? prev : ids);
    });
    setSession(next);
    next.refresh();
    return next.close;
  }, [manager, ready, userId]);

  // Nie pokazuj danych poprzedniego konta nawet w renderze przed zmianą efektu.
  const current = ready && session && session.manager === manager && session.userId === userId ? session : null;
  return <RatingsContext.Provider value={current}>
    <AvailableContext.Provider value={!!current && gold !== undefined}>
      <MvpGoldProvider holders={current ? gold : undefined} previewUserId={userId}>{children}</MvpGoldProvider>
    </AvailableContext.Provider>
  </RatingsContext.Provider>;
}

export function usePlayerRating(userId?: string | null, fresh = false): PlayerRating | undefined {
  const session = useContext(RatingsContext);
  const subscribe = useCallback((notify: Listener) =>
    session && userId ? session.subscribe(userId, notify) : noop, [session, userId]);
  useEffect(() => { if (userId) session?.want(userId, fresh); }, [session, userId, fresh]);
  return useSyncExternalStore(subscribe, () => userId ? session?.get(userId) : undefined);
}

export const useRatingsRefresh = (): (() => void) => useContext(RatingsContext)?.refresh ?? noop;
export const useRatingsAvailable = (): boolean => useContext(AvailableContext);
