'use client';
import { useState } from 'react';
import { api } from '@/lib/client';

/** The user decides whether an assistant may order for them. */
export function Consent({ assistant, returnsTo, account, request, no }: { assistant: string; returnsTo: string; account: string; request: object; no: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const allow = () => {
    setBusy(true);
    api<{ to: string }>('/api/oauth/approve', 'POST', request).then(({ to }) => window.location.assign(to), e => (setProblem(e.message), setBusy(false)));
  };
  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <h1 className="text-4xl">Let {assistant} order for you?</h1>
      <p className="mt-4 text-ink-soft">You are logged in as {account}. Next, you go to <strong className="text-ink">{returnsTo}</strong>. Stop here if you didn’t start this yourself.</p>
      <ul className="mt-6 list-disc space-y-2 pl-5">
        <li>It can search menus, change your cart, and place, track and cancel orders.</li>
        <li>It sees your delivery address in order previews.</li>
        <li>It can’t change your diet, allergies or address, and your limits apply to everything it orders.</li>
      </ul>
      {problem && <p className="problem mt-6" role="alert">{problem}</p>}
      <div className="mt-8 flex gap-3">
        <button className="btn-main" onClick={allow} disabled={busy}>Allow</button>
        <a className="btn-quiet" href={no}>Don’t allow</a>
      </div>
      <p className="mt-6 text-ink-soft">You can remove this connection on your profile page at any time.</p>
    </main>
  );
}
