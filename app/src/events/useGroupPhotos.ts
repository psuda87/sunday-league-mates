import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SessionManager, SessionState } from '../auth/sessionManager';

type Photos = Record<string, string>;
type PhotoSet = { manager: SessionManager; session: SessionState['session']; groupId: string; photos: Photos };
const empty: Photos = {};
const noSession = () => null;
const noSubscription = () => () => {};

// A full group view renews its signed URLs before their 120 s expiry.
// Match and profile views refresh on return only, without additional polling.
export function useGroupPhotos(manager: SessionManager | undefined, groupId: string | undefined, groupView?: object): Photos {
  const auth = useSyncExternalStore(manager?.subscribe ?? noSubscription, manager?.getSnapshot ?? noSession);
  const session = auth?.phase === 'ready' ? auth.session : null;
  const [result, setResult] = useState<PhotoSet | null>(null);
  useEffect(() => {
    if (!manager || !groupId || !session) { setResult(null); return; }
    let live = true, busy = false, nextRead = 0;
    let timer: number | undefined;
    let retry = false;
    const current = () => live && manager.getSnapshot().session === session;
    const schedule = (delay: number) => {
      nextRead = Date.now() + delay;
      if (groupView && current()) {
        window.clearTimeout(timer);
        timer = window.setTimeout(check, delay);
      }
    };
    const load = async () => {
      if (!current() || busy || Date.now() < nextRead) return;
      busy = true;
      try {
        const response = await manager.call<{ photos: Photos }>('profile_photo_group_list', { group_id: groupId });
        if (!current()) return;
        const photos = response?.photos;
        if (!photos || typeof photos !== 'object' || Array.isArray(photos)) throw Error('Invalid photos');
        setResult({ manager, session, groupId, photos });
        retry = false;
        schedule(90_000);
      } catch {
        // Initials on first failure, or keep the last images of this group.
        schedule(retry ? 30_000 : 700);
        retry = true;
      } finally { busy = false; }
    };
    function check() {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) void load();
    }
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    if (groupView) window.addEventListener('focus', check);
    return () => {
      live = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
      window.removeEventListener('focus', check);
    };
  }, [manager, groupId, session, groupView]);
  return result && result.manager === manager && result.session === session && result.groupId === groupId
    ? result.photos : empty;
}
