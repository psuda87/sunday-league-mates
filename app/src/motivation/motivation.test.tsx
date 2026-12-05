import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SessionManager } from '../auth/sessionManager';
import { MotivationProvider, RefereeTag } from './MotivationProvider';
import MatchMotivation from './MatchMotivation';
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

it('shows the delay in one place and sends one pair swap in the other', async () => {
  const swap = { version: 3, deadline: '2030-01-05T18:00:00Z', allowed: true };
  const call = vi.fn(async (action: string) => action === 'lineups_get' ? { team_a: ['a'], team_b: ['b'] }
    : { event_id: 'e', signup_from: '2030-01-03T18:00:00Z', swap });
  const people = [{ id: 'a', status: 'registered', display_name: 'Adam' }, { id: 'b', status: 'registered', display_name: 'Bartek' }] as unknown as MatchEntry[];
  render(<><MatchMotivation part="notice" manager={manager(call)} eventId="e" participants={people} onChanged={vi.fn()} /><MatchMotivation part="swap" manager={manager(call)} eventId="e" participants={people} onChanged={vi.fn()} /></>);
  expect(await screen.findByText(/Zapisy dla Ciebie od/)).toBeTruthy();
  await screen.findByRole('option', { name: 'Adam' });
  fireEvent.change(screen.getByLabelText('Z drużyny A'), { target: { value: 'a' } });
  fireEvent.change(screen.getByLabelText('Z drużyny B'), { target: { value: 'b' } });
  fireEvent.click(screen.getByRole('button', { name: 'Zamień' }));
  expect(call).toHaveBeenCalledWith('motivation_swap', { event_id: 'e', entry_a: 'a', entry_b: 'b', expected_version: 3 });
});

it('shows nothing extra to someone who cannot swap, also the admin', async () => {
  const call = vi.fn(async () => ({ event_id: 'e', signup_from: null, swap: { version: 1, locked: false, used: false, can_lock: true, deadline: '2030-01-05T18:00:00Z', allowed: false, history: [] } }));
  const { container } = render(<MatchMotivation part="swap" manager={manager(call)} eventId="e" participants={[]} onChanged={vi.fn()} />);
  await vi.waitFor(() => expect(call).toHaveBeenCalled());
  await Promise.resolve();
  expect(container.textContent).toBe('');
});
