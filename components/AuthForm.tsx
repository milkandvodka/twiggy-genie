'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/client';
import { ProfileFields, readProfile } from './ProfileForm';

/** A full page load, so nothing from an earlier session stays on screen. Goes back to where the login was needed, if that is on this site. */
const enter = () => {
  const next = new URL(new URLSearchParams(window.location.search).get('next') ?? '/', window.location.origin);
  window.location.assign(next.origin === window.location.origin ? next.href : '/');
};

export function DemoButton({ children, className = 'btn-main' }: { children: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const start = () => (setBusy(true), api('/api/auth/demo', 'POST').then(enter, e => (setProblem(e.message), setBusy(false))));
  return (
    <>
      <button type="button" className={className} onClick={start} disabled={busy}>{children}</button>
      {problem && <p className="problem mt-2" role="alert">{problem}</p>}
    </>
  );
}

export function AuthForm({ mode, next }: { mode: 'login' | 'signup'; next?: string }) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const signup = mode === 'signup';

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const { name, ...profile } = signup ? readProfile(form) : { name: undefined };
    setBusy(true);
    setProblem('');
    await api(`/api/auth/${mode}`, 'POST', { email: form.get('email'), password: form.get('password'), ...(signup && { name, profile }) })
      .then(enter, err => (setProblem(err.message), setBusy(false)));
  }

  return (
    <main className="mx-auto w-full max-w-lg px-3 pb-10">
      <img src="/genie.webp" alt="" className="pop mx-auto -mb-7 h-48" />
      <div className="card relative px-5 py-8 sm:px-9">
      <h1 className="text-4xl">{signup ? 'Create your account' : 'Log in'}</h1>
      <form onSubmit={submit} className="mt-6 space-y-5">
        <div><label className="label" htmlFor="email">Email</label><input className="field" id="email" name="email" type="email" autoComplete="email" required /></div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input className="field" id="password" name="password" type="password" required minLength={signup ? 8 : 1} autoComplete={signup ? 'new-password' : 'current-password'} />
          {signup && <p className="mt-1 text-ink-soft">At least 8 characters.</p>}
        </div>
        {signup && <ProfileFields />}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <button className="btn-main w-full" disabled={busy}>{signup ? 'Create account' : 'Log in'}</button>
      </form>
      <p className="mt-4 flex flex-wrap gap-x-5">
        <Link className="btn-text" href={`${signup ? '/login' : '/signup'}${next ? `?next=${encodeURIComponent(next)}` : ''}`}>{signup ? 'I have an account' : 'Create an account'}</Link>
        <DemoButton className="btn-text">Try it without signing up</DemoButton>
      </p>
      </div>
    </main>
  );
}
