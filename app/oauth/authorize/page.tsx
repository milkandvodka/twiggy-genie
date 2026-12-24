import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Header } from '@/components/Header';
import { Consent } from '@/components/Consent';
import { getDb } from '@/lib/db';
import { describe } from '@/lib/mcp';
import { authorizationRequest, denial } from '@/lib/oauth';
import { pageUser } from '@/lib/page-user';

export const metadata = { title: 'Connect an assistant' };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const params = await searchParams;
  const user = await pageUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${new URLSearchParams(params)}`)}`);

  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
  const asked = await authorizationRequest(getDb(), origin, params).catch(error => ({ problem: describe(error).message }));
  if ('problem' in asked) {
    return (
      <>
        <Header />
        <main className="mx-auto max-w-md px-4 py-10">
          <h1 className="text-4xl">This link doesn’t work</h1>
          <p className="problem mt-6" role="alert">{asked.problem}</p>
        </main>
      </>
    );
  }
  const { protocol, host } = new URL(asked.request.redirect_uri);
  return (
    <>
      <Header />
      <Consent
        assistant={asked.client.name}
        returnsTo={protocol === 'https:' ? host : protocol === 'http:' ? 'an app on this computer' : `the ${protocol.slice(0, -1)} app`}
        account={user.email ?? 'your guest account'}
        request={asked.request}
        no={await denial(getDb(), origin, params)}
      />
    </>
  );
}
