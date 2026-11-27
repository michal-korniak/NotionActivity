import { useState, type FormEvent } from 'react';
import { Activity, AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { notionSettings } from '../lib/notion/notionSettings';
import { ACTIVITY_PROPERTIES } from '../lib/notion/notionActivity';

interface NotionConnectProps {
  onConnect: (token: string, databaseInput: string) => Promise<string | null>;
  progress: string | null;
  loadError: string | null;
}

const inputClass = 'h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-400 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:focus:border-zinc-500 dark:focus:ring-zinc-800';

export function NotionConnect({ onConnect, progress, loadError }: NotionConnectProps) {
  const [token, setToken] = useState(notionSettings.token);
  const [database, setDatabase] = useState(notionSettings.databaseInput);
  const [showToken, setShowToken] = useState(false);
  const [formError, setError] = useState<string | null>(null);
  const error = formError ?? loadError;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token.trim()) { setError('Paste your Notion integration token.'); return; }
    if (!database.trim()) { setError('Paste the link to the Aktywność database.'); return; }
    setError(null);
    setError(await onConnect(token.trim(), database.trim()));
  };

  return (
    <main className="flex min-h-full items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-xl">
        <div className="mb-8 flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-[#0f3d2a] text-[#2fd18a]"><Activity className="size-5" /></div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">NotionActivity</h1>
            <p className="text-sm text-zinc-500">Step and calorie statistics from your Notion activity log</p>
          </div>
        </div>
        <form onSubmit={(e) => void submit(e)} className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-4 text-sm font-semibold">Connect to Notion</h2>
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">Integration token</span>
              <div className="relative">
                <input type={showToken ? 'text' : 'password'} value={token} onChange={(e) => setToken(e.target.value)} placeholder="ntn_…" autoComplete="off" spellCheck={false} className={`${inputClass} pr-10 font-mono`} />
                <button type="button" onClick={() => setShowToken((s) => !s)} aria-label={showToken ? 'Hide token' : 'Show token'} className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">
                  {showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-zinc-500">Link to the Aktywność database</span>
              <input value={database} onChange={(e) => setDatabase(e.target.value)} placeholder="https://www.notion.so/…/0123456789abcdef0123456789abcdef?v=…" spellCheck={false} className={inputClass} />
            </label>
          </div>

          {error && (
            <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircle className="mt-px size-3.5 shrink-0" />
              <span className="break-words">{error}</span>
            </div>
          )}

          <div className="mt-4 flex items-center justify-between gap-3">
            <p className="text-xs leading-snug text-zinc-400">The token is remembered only in this browser.</p>
            <button type="submit" disabled={progress !== null} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-[#00a35f] px-4 text-sm font-bold text-[#04140c] transition hover:brightness-110 disabled:opacity-60">
              {progress ? <><Loader2 className="size-4 animate-spin" />{progress}</> : 'Connect'}
            </button>
          </div>

          <details className="mt-4 text-xs text-zinc-500">
            <summary className="cursor-pointer select-none hover:text-zinc-700 dark:hover:text-zinc-300">How do I get a token?</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-4 leading-relaxed">
              <li>Open <a href="https://www.notion.so/profile/integrations" target="_blank" rel="noreferrer" className="text-zinc-700 underline underline-offset-2 dark:text-zinc-300">notion.so/profile/integrations</a> and create an internal integration that can read content.</li>
              <li>Copy its "Internal Integration Secret" (it starts with <code className="font-mono">ntn_</code>).</li>
              <li>In Notion, open the <span className="font-medium">Aktywność</span> database, click <span className="font-medium">•••</span> → <span className="font-medium">Connections</span> and add your integration.</li>
            </ol>
          </details>
          <details className="mt-2 text-xs text-zinc-500">
            <summary className="cursor-pointer select-none hover:text-zinc-700 dark:hover:text-zinc-300">What the database must contain</summary>
            <p className="mt-2 leading-relaxed">One page per day with the properties <code className="font-mono">{ACTIVITY_PROPERTIES.date}</code> (date) and <code className="font-mono">{ACTIVITY_PROPERTIES.steps}</code> (number). Optional: <code className="font-mono">{ACTIVITY_PROPERTIES.calories}</code> (number), <code className="font-mono">{ACTIVITY_PROPERTIES.device}</code> and <code className="font-mono">{ACTIVITY_PROPERTIES.note}</code> (text).</p>
          </details>
        </form>
      </div>
    </main>
  );
}
