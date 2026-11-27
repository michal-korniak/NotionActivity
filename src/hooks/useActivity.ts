import { useCallback, useEffect, useRef, useState } from 'react';
import { importActivity, type ActivityImport } from '../lib/notion/notionActivity';
import { notionSettings, parseDatabaseId } from '../lib/notion/notionSettings';

const CACHE_KEY = 'na:activity-cache';

function readCache(): ActivityImport | null {
  try { const raw = localStorage.getItem(CACHE_KEY); return raw ? JSON.parse(raw) as ActivityImport : null; } catch { return null; }
}

function writeCache(data: ActivityImport | null) {
  try { if (data) localStorage.setItem(CACHE_KEY, JSON.stringify(data)); else localStorage.removeItem(CACHE_KEY); } catch { /* storage full or unavailable */ }
}

export interface ActivityController {
  data: ActivityImport | null;
  loading: string | null;
  error: string | null;
  connected: boolean;
  connect: (token: string, databaseInput: string) => Promise<string | null>;
  refresh: () => Promise<void>;
  disconnect: () => void;
}

// The last import is kept in the browser so the dashboard opens at once; a fresh copy is then fetched from Notion.
export function useActivity(): ActivityController {
  const [data, setData] = useState<ActivityImport | null>(readCache);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(() => Boolean(notionSettings.token() && parseDatabaseId(notionSettings.databaseInput())));
  const busy = useRef(false);

  const load = useCallback(async (token: string, databaseId: string): Promise<string | null> => {
    if (busy.current) return null;
    busy.current = true;
    setError(null);
    try {
      const result = await importActivity(token, databaseId, setLoading);
      setData(result);
      writeCache(result);
      return null;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      return message;
    } finally {
      busy.current = false;
      setLoading(null);
    }
  }, []);

  const refresh = useCallback(async () => {
    const databaseId = parseDatabaseId(notionSettings.databaseInput());
    if (notionSettings.token() && databaseId) await load(notionSettings.token(), databaseId);
  }, [load]);

  const connect = useCallback(async (token: string, databaseInput: string) => {
    const databaseId = parseDatabaseId(databaseInput);
    if (!databaseId) return 'Paste the link to the Aktywność database.';
    const failure = await load(token, databaseId);
    if (!failure) { notionSettings.save(token, databaseInput); setConnected(true); }
    return failure;
  }, [load]);

  const disconnect = useCallback(() => { notionSettings.forgetToken(); writeCache(null); setData(null); setConnected(false); }, []);

  useEffect(() => { if (connected) void refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return { data, loading, error, connected, connect, refresh, disconnect };
}
