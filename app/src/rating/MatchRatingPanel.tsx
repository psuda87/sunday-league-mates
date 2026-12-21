import '../groups/GroupControls.css';
import { memo, useCallback, useEffect, useState } from 'react';
import { formatRating, RATING_START } from './rating';
import type { SessionManager } from '../auth/sessionManager';
import { scoreWarnings } from './ratingContracts';
import type { MatchRatingState, Team } from './ratingContracts';
import { useMatchRating } from './useMatchRating';
import { useRatingsRefresh } from './RatingProvider';
import { useMotivationRefresh } from '../motivation/MotivationProvider';
import './ratingPanel.css';

const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const dateTime = new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const when = (iso: string) => dateTime.format(new Date(iso));
const teamName = (team: Team | null) => (team === 'a' ? 'Drużyna A' : team === 'b' ? 'Drużyna B' : 'Bez drużyny');
const count = (value: string) => Math.max(0, Math.min(50, Math.trunc(Number(value) || 0)));

function Result({ state }: { state: MatchRatingState }) {
  const r = state.result;
  if (!r) return <p className="slm-rating-note">Okno oceniania jest zamknięte. Wynik głosowania pojawi się po przeliczeniu.</p>;
  const name = state.participants.find(p => p.user_id === r.mvp_user)?.display_name;
  return <div className="slm-rating-result">
    <p><strong>MVP meczu:</strong> {r.mvp_outcome === 'gold' ? (name ?? 'Zawodnik') : r.mvp_outcome === 'tie' ? 'remis — bez MVP Gold' : r.mvp_outcome === 'no_quorum' ? 'za mało głosów (potrzebna co najmniej połowa uczestników)' : 'nikt nie głosował'}</p>
    <p><strong>Akcja meczu:</strong> {r.action_team ? teamName(r.action_team) : 'bez rozstrzygnięcia'}</p>
  </div>;
}

/** Zakładka „Oceny” w szczegółach meczu: oceny 1–10, głos na MVP, akcja meczu, własne gole i wynik. */
export default function MatchRatingPanel({ manager, userId, eventId, active = true }: { manager: SessionManager; userId: string; eventId: string; active?: boolean }) {
  const api = useMatchRating(manager, eventId, active);
  const refreshRatings = useRatingsRefresh();
  const s = api.state;
  const [showHelp, setShowHelp] = useState(false);
  useEffect(() => { if (s?.result) refreshRatings(); }, [s?.result, refreshRatings]);

  if (!s) return <section className="slm-panel slm-rating-panel"><h2>Oceny</h2>{api.error ? <><p role="alert">{api.error}</p><button type="button" onClick={() => void api.reload()}>Spróbuj ponownie</button></> : <p>Ładowanie ocen…</p>}</section>;
  const earlyMvp = s.phase === 'open' && s.gold_user ? s.participants.find(p => p.user_id === s.gold_user)?.display_name ?? 'Zawodnik' : null;
  const canBallot = s.phase === 'open' && s.can_rate && !s.my.submitted;
  return <section className="slm-panel slm-rating-panel" aria-busy={api.pending}>
    <div className="slm-rating-head"><h2>Oceny</h2><button type="button" className="slm-rating-info-button" aria-label="Jak działają oceny" aria-expanded={showHelp} aria-controls="slm-rating-help" onClick={() => setShowHelp(v => !v)}>i</button></div>
    {showHelp && <div id="slm-rating-help" role="note" className="slm-rating-help"><p>Każdy uczestnik meczu ocenia pozostałych w skali 1–10. Oceny są anonimowe, a ocenianie trwa 48 godzin od końca meczu.</p><p>Zatwierdzonego głosu nie można zmienić. Brak oceny nie wpływa na średnią.</p><p>Nowy zawodnik zaczyna od {formatRating(RATING_START)}, a pierwsza zmiana oceny następuje po 5 ocenionych meczach. Potem ocena zmienia się po każdym ocenionym meczu.</p><p>Głos na MVP oddajesz na jednego zawodnika. Gdy wynik jest już przesądzony, MVP trafia do zawodnika od razu.</p><p>Gole, asysty i frekwencja tylko dodają niewielki bonus.</p></div>}
    {s.phase === 'disabled' && <p className="slm-rating-note">Ten mecz nie podlega ocenianiu.</p>}
    {s.phase === 'before' && <p className="slm-rating-note">Ocenianie otworzy się po zakończeniu meczu i potrwa 48 godzin.</p>}
    {s.phase === 'open' && <p className="slm-rating-note">Ocenianie otwarte do: <strong>{when(s.closes_at)}</strong>. Oceny są anonimowe.</p>}
    {earlyMvp && <p className="slm-rating-result"><strong>MVP meczu:</strong> {earlyMvp} — wynik głosowania jest już przesądzony.</p>}
    {s.phase === 'closed' && <Result state={s} />}
    {api.error && <p role="alert" className="slm-rating-error">{api.error}</p>}
    {api.notice && <p role="status" className="slm-rating-ok">{api.notice}</p>}

    {/* Nowe dane serwera inicjalizują tylko odpowiadający im formularz.
        Edycja goli nie resetuje głosowania, a pierwszy klik nie czeka na efekt. */}
    {(s.phase === 'open' || s.score) &&
      <ScoreForm key={JSON.stringify([s.event_id, s.score])} state={s} api={api} />}

    {s.phase === 'open' && !s.can_rate && <p className="slm-rating-note">Oceniać mogą tylko zawodnicy, którzy zagrali w tym meczu.</p>}
    {s.phase === 'open' && s.can_rate &&
      <GoalsForm key={JSON.stringify([s.event_id, s.my.goals])} initial={s.my.goals} api={api} />}
    {s.phase === 'open' && s.can_rate && s.my.submitted && <p className="slm-rating-ok">Twoje oceny i głosy są zapisane. Nie można ich już zmienić.</p>}
    {canBallot && <BallotForm key={JSON.stringify([s.event_id, s.my.ratings, s.my.mvp_user, s.my.action_team])}
      state={s} userId={userId} api={api} />}
  </section>;
}

type RatingApi = ReturnType<typeof useMatchRating>;
interface FormProps { state: MatchRatingState; api: RatingApi }

function ScoreForm({ state: s, api }: FormProps) {
  const [scoreA, setScoreA] = useState(() => s.score ? String(s.score.a) : '');
  const [scoreB, setScoreB] = useState(() => s.score ? String(s.score.b) : '');
  const warnings = scoreWarnings(s);
  return <fieldset className="slm-rating-block" disabled={!s.can_rate || api.pending}>
    <legend>Wynik meczu</legend>
    <div className="slm-rating-score">
      <label>Drużyna A<input inputMode="numeric" aria-label="Gole drużyny A" value={scoreA} onChange={e => setScoreA(e.target.value.replace(/\D/g, '').slice(0, 2))} /></label>
      <span aria-hidden="true">:</span>
      <label>Drużyna B<input inputMode="numeric" aria-label="Gole drużyny B" value={scoreB} onChange={e => setScoreB(e.target.value.replace(/\D/g, '').slice(0, 2))} /></label>
      {s.can_rate && <button type="button" disabled={scoreA === '' || scoreB === ''} onClick={() => void api.saveScore(Number(scoreA), Number(scoreB))}>Zapisz wynik</button>}
    </div>
    {s.score && <p className="slm-rating-note">Ostatnia zmiana: {s.score.changed_by}, {when(s.score.changed_at)}</p>}
    {warnings.map(w => <p key={w} role="note" className="slm-rating-warning">⚠ {w}</p>)}
  </fieldset>;
}

function GoalsForm({ initial, api }: { initial: number; api: RatingApi }) {
  const [goals, setGoals] = useState(String(initial));
  const refreshRatings = useRatingsRefresh();
  return <fieldset className="slm-rating-block" disabled={api.pending}>
    <legend>Twoje gole</legend>
    <div className="slm-rating-score">
      <label>Gole<input inputMode="numeric" value={goals} onChange={e => setGoals(e.target.value.replace(/\D/g, '').slice(0, 2))} /></label>
      <button type="button" onClick={() => void api.saveStats(count(goals)).then(saved => { if (saved) refreshRatings(); })}>Zapisz</button>
    </div>
  </fieldset>;
}

interface RowProps {
  player: MatchRatingState['participants'][number];
  eventId: string;
  score?: number;
  isMvp: boolean;
  onMvp: (id: string) => void;
  onScore: (id: string, value: number) => void;
}

const RatingRow = memo(function RatingRow({ player, eventId, score, isMvp, onMvp, onScore }: RowProps) {
  const { user_id, display_name, team } = player;
  return <li>
    <div className="slm-rating-who"><strong>{display_name}</strong><small>{teamName(team)}</small>
      <label className="slm-rating-mvp"><input type="radio" name={`mvp-${eventId}`} checked={isMvp} onChange={() => onMvp(user_id)} /> MVP</label>
    </div>
    <div className="slm-rating-scale" role="radiogroup" aria-label={`Ocena: ${display_name}`}>
      {SCORES.map(n => <button key={n} type="button" role="radio" aria-checked={score === n} onClick={() => onScore(user_id, n)}>{n}</button>)}
    </div>
  </li>;
});

function BallotForm({ state: s, userId, api }: FormProps & { userId: string }) {
  const refreshMotivation = useMotivationRefresh();
  const [ratings, setRatings] = useState(s.my.ratings);
  const [mvp, setMvp] = useState(s.my.mvp_user);
  const [action, setAction] = useState(s.my.action_team);
  const [confirm, setConfirm] = useState(false);
  const others = s.participants.filter(p => p.user_id !== userId);
  const hasTeams = s.participants.some(p => p.team);
  const toggleScore = useCallback((id: string, value: number) => {
    setRatings(previous => {
      const next = { ...previous };
      if (next[id] === value) delete next[id];
      else next[id] = value;
      return next;
    });
  }, []);

  return <>
    <fieldset className="slm-rating-block" disabled={api.pending}>
      <legend>Oceń zawodników (1–10)</legend>
      {others.length > 0 && <p className="slm-rating-note">Do odznaki i zamiany w składach liczy się MVP i ocena ponad połowy zawodników.</p>}
      {others.length === 0 && <p className="slm-rating-note">Brak innych zawodników do oceny.</p>}
      <ul className="slm-rating-list">{others.map(p =>
        <RatingRow key={p.user_id} player={p} eventId={s.event_id} score={ratings[p.user_id]}
          isMvp={mvp === p.user_id} onMvp={setMvp} onScore={toggleScore} />
      )}</ul>
      {mvp && <button type="button" className="slm-rating-link" onClick={() => setMvp(null)}>Usuń głos na MVP</button>}
    </fieldset>
    {hasTeams && <fieldset className="slm-rating-block" disabled={api.pending}>
      <legend>Akcja meczu — która drużyna?</legend>
      <div className="slm-rating-teams" role="radiogroup" aria-label="Akcja meczu">{(['a', 'b'] as const).map(t => <button key={t} type="button" role="radio" aria-checked={action === t} onClick={() => setAction(action === t ? null : t)}>{teamName(t)}</button>)}</div>
    </fieldset>}
    {others.length > 0 && !mvp && <p className="slm-rating-note">Wybierz MVP, aby zapisać oceny.</p>}
    {!confirm ? <button type="button" className="slm-rating-submit" disabled={api.pending || (others.length > 0 && !mvp)} onClick={() => setConfirm(true)}>Zapisz oceny</button>
      : <div role="alertdialog" aria-label="Potwierdzenie ocen" className="slm-rating-confirm">
        <p>Po zapisaniu nie zmienisz już ocen ani głosów w tym meczu. Zapisać?</p>
        <button type="button" onClick={() => setConfirm(false)}>Wróć</button>
        <button type="button" className="slm-rating-submit" disabled={api.pending || (others.length > 0 && !mvp)} onClick={() => void api.rate({ ratings, mvp_user: mvp, action_team: action }).then(saved => { if (saved) refreshMotivation(); })}>Tak, zapisz</button>
      </div>}
  </>;
}
