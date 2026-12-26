import { useCallback, useEffect, useRef, useState } from 'react';
import type { Snapshot } from '../types';
import { request, RequestError } from './request';

export const interval = 15000;
export type Status = { user: string; version: string; age: number; snapshot: Snapshot };
type State = { status: Status | null; error: RequestError | null };

/* Repete enquanto a aba está à vista. Uma falha passageira mantém os últimos dados na tela. */
export function useStatus() {
  const [state, setState] = useState<State>({ status: null, error: null });
  const running = useRef(false);
  const refresh = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      const status = await request<Status>('/api/status');
      const loaded = document.getElementById('root')?.dataset.version;
      // Depois de uma publicação, a página aberta passa a usar os arquivos novos.
      if (loaded && loaded !== status.version) return window.location.reload();
      setState({ status, error: null });
    } catch (error) {
      const failure = error as RequestError;
      const refused = failure.status === 401 || failure.status === 403;
      setState((current) => ({ status: refused ? null : current.status, error: failure }));
    } finally {
      running.current = false;
    }
  }, []);
  const refused = state.error?.status === 401 || state.error?.status === 403;
  useEffect(() => {
    if (refused) return;
    const tick = () => {
      if (!document.hidden) void refresh();
    };
    tick();
    const timer = setInterval(tick, interval);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh, refused]);
  return { ...state, refresh };
}
