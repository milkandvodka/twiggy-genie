'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/client';

/** Connects another AI assistant to this user's Twiggy account. */
export function Tokens({ address }: { address: string }) {
  const { data: tokens, reload } = useApi<{ id: string; label: string }[]>('/api/tokens');
  const [fresh, setFresh] = useState('');
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState('');
  const act = (promise: Promise<any>) => promise.then(r => (r.token && setFresh(r.token), setCopied(false), reload()), e => setProblem(e.message));
  const config = fresh && JSON.stringify({ mcpServers: { twiggy: { url: address, headers: { Authorization: `Bearer ${fresh}` } } } }, null, 2);

  return (
    <section>
      <h2 className="text-2xl">Order from another assistant</h2>
      <p className="mt-2 max-w-[60ch] text-ink-soft">Claude, Cursor and other assistants that support MCP can order for you. They follow the same rules as Genie: your diet, your allergies, and a yes before every order.</p>
      <p className="mt-4 max-w-[60ch]">Add this address as a connector. The assistant then sends you here to log in and approve it:</p>
      <p className="mt-2 overflow-x-auto rounded-lg border border-steel-line bg-white px-3 py-2 font-semibold">{address}</p>
      <p className="mt-6 max-w-[60ch]">If your assistant asks for a key instead, create one here.</p>
      <button className="btn-quiet mt-2" onClick={() => act(api('/api/tokens', 'POST', { label: `Created ${new Date().toLocaleDateString('en-IN')}` }))}>Create a key</button>
      {fresh && (
        <div className="mt-4 rounded-xl border border-steel-line bg-white p-4">
          <p className="font-semibold">Paste this into your assistant’s MCP settings. The key is shown only once.</p>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-steel p-3 text-sm">{config}</pre>
          <button className="btn-main mt-3" onClick={() => navigator.clipboard.writeText(config).then(() => setCopied(true), () => setProblem('Select the text and copy it by hand.'))}>{copied ? 'Copied' : 'Copy'}</button>
        </div>
      )}
      <ul className="mt-4 divide-y divide-steel-line">
        {tokens?.map(t => (
          <li key={t.id} className="flex items-center justify-between gap-4">
            <span>{t.label || 'Key'}</span>
            <button className="btn-text" onClick={() => act(api(`/api/tokens/${t.id}`, 'DELETE'))}>Remove</button>
          </li>
        ))}
      </ul>
      {problem && <p className="problem mt-3" role="alert">{problem}</p>}
    </section>
  );
}

export function LogOut() {
  return <button className="btn-text" onClick={() => api('/api/auth/logout', 'POST').finally(() => window.location.assign('/'))}>Log out</button>;
}
