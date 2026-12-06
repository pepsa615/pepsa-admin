import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseAsyncOptions {
  /** Poll the loader on this interval while the hook is mounted. */
  pollMs?: number;
}

export interface ReloadOptions {
  /** Keep showing existing data instead of flashing the loading state. */
  soft?: boolean;
}

export function useAsync<T>(
  loader: () => Promise<T>,
  dependencies: unknown[] = [],
  options: UseAsyncOptions = {},
) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error>();
  const [loading, setLoading] = useState(true);
  const hasData = useRef(false);
  const { pollMs } = options;

  const load = useCallback(
    async (reloadOptions?: ReloadOptions) => {
      const soft = reloadOptions?.soft ?? false;
      if (!soft || !hasData.current) {
        setLoading(true);
        setError(undefined);
      }
      try {
        const next = await loader();
        setData(next);
        hasData.current = true;
      } catch (cause) {
        setError(cause instanceof Error ? cause : new Error('Request failed'));
      } finally {
        setLoading(false);
      }
    },
    dependencies,
  );

  useEffect(() => {
    hasData.current = false;
    void load();
  }, [load]);

  useEffect(() => {
    if (!pollMs || pollMs <= 0) return;
    const timer = window.setInterval(() => {
      void load({ soft: true });
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [load, pollMs]);

  return { data, error, loading, reload: load };
}