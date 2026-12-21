import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { SessionManager } from '../auth/sessionManager';
import { useGroupPhotos } from './useGroupPhotos';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

it('renews only a visible group and coalesces focus, visibility and online events', async () => {
  vi.useFakeTimers();
  const auth = { phase: 'ready', session: { user_id: 'a' } };
  const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const call = vi.fn().mockResolvedValueOnce({ photos: { a: 'first' } })
    .mockRejectedValueOnce(Error('temporary')).mockResolvedValue({ photos: { a: 'renewed' } });
  const manager = { call, getSnapshot: () => auth, subscribe: () => () => {} } as unknown as SessionManager;
  const group = {};
  const view = renderHook(() => useGroupPhotos(manager, 'group', group));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(view.result.current).toEqual({ a: 'first' });
  visible.mockReturnValue('hidden');
  await act(async () => { await vi.advanceTimersByTimeAsync(100_000); });
  expect(call).toHaveBeenCalledTimes(1);
  visible.mockReturnValue('visible');
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
  });
  expect(call).toHaveBeenCalledTimes(2);
  expect(view.result.current).toEqual({ a: 'first' });
  await act(async () => { await vi.advanceTimersByTimeAsync(700); });
  expect(view.result.current).toEqual({ a: 'renewed' });
  view.unmount();
  await vi.advanceTimersByTimeAsync(100_000);
  expect(call).toHaveBeenCalledTimes(3);
});

it('isolates signed URLs by session and never polls a match', async () => {
  vi.useFakeTimers();
  let auth = { phase: 'ready', session: { user_id: 'a' } };
  const call = vi.fn().mockResolvedValueOnce({ photos: { a: 'private' } })
    .mockResolvedValueOnce({ photos: { b: 'other' } });
  const manager = { call, getSnapshot: () => auth, subscribe: () => () => {} } as unknown as SessionManager;
  const view = renderHook(() => useGroupPhotos(manager, 'group'));
  await act(async () => { await vi.advanceTimersByTimeAsync(180_000); });
  expect(call).toHaveBeenCalledTimes(1);
  expect(view.result.current).toEqual({ a: 'private' });
  auth = { phase: 'ready', session: { user_id: 'b' } };
  view.rerender();
  expect(view.result.current).toEqual({});
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(view.result.current).toEqual({ b: 'other' });
});
