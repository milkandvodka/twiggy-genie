import { AuthForm } from '@/components/AuthForm';
import { Header } from '@/components/Header';

export const metadata = { title: 'Log in' };

export default function Page() {
  return <><Header signedIn={false} /><AuthForm mode="login" /></>;
}
