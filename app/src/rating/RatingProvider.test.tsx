import { Profiler } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SessionManager } from '../auth/sessionManager';
import MemberRating from '../ui/MemberRating';
import MemberStats from '../ui/MemberStats';
import { RatingProvider, usePlayerRating, useRatingsAvailable, useRatingsRefresh } from './RatingProvider';
import { useMvpGold } from './mvpGold';

function Probe({ id, fresh = false }: { id: string; fresh?: boolean }) {
  const r = usePlayerRating(id, fresh), gold = useMvpGold(id), available = useRatingsAvailable();
  return <span data-testid={id}>{r ? `${r.rating}:${r.final}` : 'none'}|{gold ? 'gold' : 'plain'}|{available ? 'on' : 'off'}</span>;
}
function pendingResponse() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>(done => { resolve = done; });
  return { promise, resolve };
}

const manager = (call: (action: string, body?: Record<string, unknown>) => Promise<unknown>, userId = 'me') => {
  const snapshot = { phase: 'ready', session: { user_id: userId }, message: '' };
  return { call, subscribe: () => () => {}, getSnapshot: () => snapshot } as unknown as SessionManager;
};

describe('RatingProvider', () => {
  it('loads own rating and Gold holders once, and other players lazily', async () => {
    const call = vi.fn(async (action: string, body?: Record<string, unknown>) => action === 'ratings_overview'
      ? { me: { user_id: 'me', rating: 7.43, final: true, rated_matches: 6 }, gold: ['u2'] }
      : { user_id: body!.user_id, rating: 8.1, final: true, rated_matches: 9, gold: true });
    render(<RatingProvider manager={manager(call)} userId="me"><Probe id="me" /><Probe id="u2" /></RatingProvider>);
    await waitFor(() => expect(screen.getByTestId('me')).toHaveTextContent('7.43:true|plain|on'));
    await waitFor(() => expect(screen.getByTestId('u2')).toHaveTextContent('8.1:true|gold|on'));
    expect(call.mock.calls.filter(c => c[0] === 'ratings_player')).toEqual([['ratings_player', { user_id: 'u2' }]]);
  });
  it('stays off and silent when the backend is not deployed yet', async () => {
    const call = vi.fn(async () => { throw new Error('invalid_action'); });
    render(<RatingProvider manager={manager(call)} userId="me"><Probe id="me" /></RatingProvider>);
    await waitFor(() => expect(call).toHaveBeenCalled());
    expect(screen.getByTestId('me')).toHaveTextContent('none|plain|off');
  });
  it('re-reads a player on every profile open (fresh) but not for list cards', async () => {
    let goals = 1;
    const call = vi.fn(async (action: string, body?: Record<string, unknown>) => action === 'ratings_overview'
      ? { me: { user_id: 'me', rating: 7, final: true, rated_matches: 1 }, gold: [] }
      : { user_id: body!.user_id, rating: 8, final: true, rated_matches: goals++, gold: false });
    const m = manager(call);
    const view = render(<RatingProvider manager={m} userId="me"><Probe id="u2" /></RatingProvider>);
    await waitFor(() => expect(screen.getByTestId('u2')).toHaveTextContent('8:true'));
    view.rerender(<RatingProvider manager={m} userId="me"><Probe id="u2" /><Probe id="u2" fresh /></RatingProvider>);
    await waitFor(() => expect(call.mock.calls.filter(c => c[0] === 'ratings_player')).toHaveLength(2));
  });

  it('updates only subscribers of the player whose response arrived', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => 'p' + i);
    const requests = new Map(ids.map(id => [id, pendingResponse()]));
    const call = vi.fn(async (action: string, body?: Record<string, unknown>) => action === 'ratings_overview'
      ? { me: { user_id: 'me', rating: 6, final: false }, gold: [] }
      : requests.get(String(body?.user_id))!.promise);
    const updates = vi.fn();
    function Availability() { return <span>{useRatingsAvailable() ? 'ready' : 'waiting'}</span>; }
    render(<RatingProvider manager={manager(call)} userId="me">
      <Profiler id="availability" onRender={updates}><Availability /></Profiler>
      {ids.map(id => <div key={id}>
        <Profiler id={id + '-rating'} onRender={updates}><MemberRating id={id} /></Profiler>
        <Profiler id={id + '-stats'} onRender={updates}><MemberStats id={id} /></Profiler>
      </div>)}
    </RatingProvider>);
    await screen.findByText('ready');
    for (const [id, request] of requests) {
      updates.mockClear();
      await act(async () => request.resolve({ user_id: id, rating: 8, final: true, stats: { played: 3, goals: 2, mvp: 1 } }));
      expect(updates.mock.calls.map(([key]) => key).sort()).toEqual([id + '-rating', id + '-stats']);
    }
    expect(call).toHaveBeenCalledTimes(1 + ids.length);
    expect(screen.getAllByLabelText('Ocena 8,0 na 10')).toHaveLength(ids.length);
    expect(screen.getAllByLabelText('MVP 1, gole 2')).toHaveLength(ids.length);
  });

  it('drops cached and late results when switching accounts with cards still mounted', async () => {
    const late = pendingResponse();
    const first = manager(async (action, body) => action === 'ratings_overview'
      ? { me: { user_id: 'me', rating: 7, final: true }, gold: ['u2'] }
      : body?.user_id === 'u2' ? { user_id: 'u2', rating: 9, final: true } : late.promise);
    const second = manager(async (action, body) => action === 'ratings_overview'
      ? { me: { user_id: 'other', rating: 6, final: false }, gold: [] }
      : { user_id: body?.user_id, rating: 5, final: true }, 'other');
    const cards = <><Probe id="u2" /><Probe id="u3" /></>;
    const view = render(<RatingProvider manager={first} userId="me">{cards}</RatingProvider>);
    await screen.findByText('9:true|gold|on');
    view.rerender(<RatingProvider manager={second} userId="other">{cards}</RatingProvider>);
    expect(screen.getByTestId('u2')).toHaveTextContent('none|plain|off');
    await screen.findAllByText('5:true|plain|on');
    await act(async () => late.resolve({ user_id: 'u3', rating: 10, final: true }));
    expect(screen.getAllByText('5:true|plain|on')).toHaveLength(2);
  });

  it('shares the initial overview with the open profile', async () => {
    const call = vi.fn(async () => ({ me: { user_id: 'me', rating: 6, final: false }, gold: [] }));
    render(<RatingProvider manager={manager(call)} userId="me"><Probe id="me" fresh /></RatingProvider>);
    await screen.findByText('6:false|plain|on');
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('repeats an in-flight overview after a save', async () => {
    const first = pendingResponse();
    const call = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue({
      me: { user_id: 'me', rating: 8, final: true }, gold: ['me'],
    });
    function Save() {
      const refresh = useRatingsRefresh();
      return <button onClick={() => refresh()}>save</button>;
    }
    render(<RatingProvider manager={manager(call)} userId="me"><Probe id="me" /><Save /></RatingProvider>);
    expect(call).toHaveBeenCalledTimes(1);
    act(() => screen.getByRole('button').click());
    await act(async () => first.resolve({ me: { user_id: 'me', rating: 6, final: false }, gold: [] }));
    expect(screen.getByTestId('me')).toHaveTextContent('8:true|gold|on');
    expect(call).toHaveBeenCalledTimes(2);
  });
});
