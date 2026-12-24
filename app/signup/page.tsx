import { AuthForm } from '@/components/AuthForm';
import { Header } from '@/components/Header';

export const metadata = { title: 'Sign up' };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return <div className="min-h-dvh bg-marigold"><Header signedIn={false} /><AuthForm mode="signup" next={(await searchParams).next} /></div>;
}
