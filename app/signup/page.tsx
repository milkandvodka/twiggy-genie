import { AuthForm } from '@/components/AuthForm';
import { Header } from '@/components/Header';

export const metadata = { title: 'Sign up' };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return <><Header signedIn={false} /><AuthForm mode="signup" next={(await searchParams).next} /></>;
}
