import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SessionManager } from '../auth/sessionManager';
import { MotivationProvider, RefereeTag } from './MotivationProvider';
import MatchMotivation, { useMotivation } from './MatchMotivation';
import type { MatchEntry } from '../events/premiumContracts';

afterEach(cleanup);
const session = { phase: 'ready', session: { user_id: 'me' } };
const manager = (call: unknown) => ({ call, subscribe: () => () => {}, getSnapshot: () => session }) as unknown as SessionManager;

it('reminds about an open ballot, opens the match and shows the whistle', async () => {
  const call = vi.fn(async () => ({ referees: ['x'], pending: [{ event_id: 'e1', name: 'Czwartek', closes_at: '2030-01-05T20:00:00Z', voted: 4, participants: 9 }] }));
  const onRate = vi.fn();
  render(<MotivationProvider manager={manager(call)} userId="me" onRate={onRate}><RefereeTag userId="x" /></MotivationProvider>);
  expect(await screen.findByText(/Zagłosowało 4 z 9/)).toBeTruthy();
  expect(screen.getByRole('img', { name: /Sędzia/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Oceń teraz' }));
  expect(onRate).toHaveBeenCalledWith('e1');
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('shows the signup delay notice', async () => {
  const call = vi.fn(async () => ({ event_id: 'e', signup_from: '2030-01-03T18:00:00Z', swap: { version: 3, deadline: '2030-01-05T18:00:00Z', allowed: false } }));
  render(<MatchMotivation manager={manager(call)} eventId="e" participants={[] as MatchEntry[]} />);
  expect(await screen.findByText(/Zapisy dla Ciebie od/)).toBeTruthy();
});

it('sends one pair swap with the lineup version', async () => {
  const call = vi.fn(async () => ({ event_id: 'e', signup_from: null, swap: { version: 3, deadline: '2030-01-05T18:00:00Z', allowed: true } }));
  let api: ReturnType<typeof useMotivation> | undefined;
  function Probe() { api = useMotivation(manager(call), 'e', true, 0); return null; }
  render(<Probe />);
  await vi.waitFor(() => expect(api?.state?.swap.allowed).toBe(true));
  await api!.swap('a', 'b');
  expect(call).toHaveBeenCalledWith('motivation_swap', { event_id: 'e', entry_a: 'a', entry_b: 'b', expected_version: 3 });
});
