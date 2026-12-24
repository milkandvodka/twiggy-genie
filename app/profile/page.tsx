import { Page } from '@/components/Header';
import { ProfileForm } from '@/components/ProfileForm';
import { LogOut, Tokens } from '@/components/Tokens';
import { pageOrigin, requireUser } from '@/lib/page-user';

export const metadata = { title: 'Profile' };

export default async function ProfilePage() {
  const user = await requireUser();
  return (
    <Page>
      <div className="space-y-14">
        <section>
          <div className="flex items-baseline justify-between"><h1 className="text-5xl">Your profile</h1><LogOut /></div>
          <p className="mb-6 mt-2 text-ink-soft">Every search and every order follows what you set here.</p>
          <ProfileForm user={user} />
        </section>
        <Tokens address={`${await pageOrigin()}/mcp`} />
      </div>
    </Page>
  );
}
