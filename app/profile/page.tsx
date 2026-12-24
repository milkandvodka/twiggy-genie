import { Header } from '@/components/Header';
import { ProfileForm } from '@/components/ProfileForm';
import { LogOut, Tokens } from '@/components/Tokens';
import { pageOrigin, requireUser } from '@/lib/page-user';

export const metadata = { title: 'Profile' };

export default async function ProfilePage() {
  const user = await requireUser();
  return (
    <>
      <Header />
      <main className="mx-auto max-w-2xl space-y-12 px-4 py-8">
        <section>
          <div className="flex items-baseline justify-between"><h1 className="text-4xl">Your profile</h1><LogOut /></div>
          <p className="mb-6 mt-2 text-ink-soft">Every search and every order follows what you set here.</p>
          <ProfileForm user={user} />
        </section>
        <Tokens address={`${await pageOrigin()}/mcp`} />
      </main>
    </>
  );
}
