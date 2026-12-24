'use client';

import { useEffect, useState } from 'react';
import type { MonthlyDataset } from '@/domain/finance';
import { api } from './api';

export type DemandRange = {
  start: string;
  end: string;
  storeIds: number[];
  dataset?: 'sales' | 'losses' | MonthlyDataset;
  commercial?: boolean;
};

export function useReport<T>(
  url: string,
  missingRanges: (report: T) => DemandRange[],
  revision = 0,
  // Consultas do mesmo recorte: a leitura anterior fica na tela enquanto a nova não chega.
  scope = '',
) {
  const [result, setResult] = useState<{
    url: string;
    scope: string;
    revision: number;
    data: T;
  } | null>(null);
  const [failure, setFailure] = useState<{ url: string; message: string } | null>(null);
  useEffect(() => {
    if (!url) return;
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let lastRequest = 0;
    let initialized = false;
    const fetchData = async () => {
      let interval = 20000;
      try {
        if (document.hidden && initialized) return;
        const data = await api<T>(url, { signal: stop.signal });
        if (stop.signal.aborted) return;
        initialized = true;
        setResult({ url, scope, revision, data });
        setFailure(null);
        const ranges = missingRanges(data);
        if (ranges.length) {
          interval = 4000;
          if (Date.now() - lastRequest > 240000) {
            lastRequest = Date.now();
            await api('/api/coverage', {
              method: 'POST',
              signal: stop.signal,
              body: JSON.stringify({ ranges }),
            });
          }
        }
      } catch (error) {
        if (!stop.signal.aborted) setFailure({ url, message: (error as Error).message });
      } finally {
        if (!stop.signal.aborted) timer = setTimeout(() => void fetchData(), interval);
      }
    };
    void fetchData();
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [url, missingRanges, revision, scope]);
  const error = failure?.url === url ? failure.message : '';
  const refreshing = Boolean(
    result && result.url !== url && url && scope && result.scope === scope && !error,
  );
  return {
    data: result?.url === url || refreshing ? result!.data : null,
    refreshing,
    error,
    // Revisão a que os dados da tela pertencem.
    loaded: result?.revision ?? revision,
  };
}
