'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Calls our API and throws an Error whose message can be shown to the user as it is. */
export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, { method, body: body === undefined || body instanceof Blob ? body : JSON.stringify(body) }).catch(() => {
    throw new Error('Twiggy can’t be reached. Check your connection and try again.');
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(data?.error?.message ?? 'Something went wrong. Try again.'), { code: data?.error?.code, details: data?.error });
  return data;
}

const CHANGED = 'twiggy:changed';
/** Tells every component on the page that the cart or orders may have changed. */
export const announceChange = () => window.dispatchEvent(new Event(CHANGED));

/** Data from our API that reloads whenever something changes, and every `pollMs` if given. */
export function useApi<T>(path: string, pollMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(path);
  const reload = useCallback(
    () => api<T>(path).then(
      // A slow answer to an earlier search must not replace the current one.
      d => void (latest.current === path && (setData(d), setError(''))),
      e => void (latest.current === path && setError(e.message)),
    ),
    [path],
  );
  useEffect(() => {
    latest.current = path;
    void reload();
    window.addEventListener(CHANGED, reload);
    const timer = pollMs ? setInterval(reload, pollMs) : undefined;
    return () => (window.removeEventListener(CHANGED, reload), clearInterval(timer));
  }, [reload, path, pollMs]);
  return { data, error, setData, reload };
}
