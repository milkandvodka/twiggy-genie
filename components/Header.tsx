'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const PAGES = [['/', 'Genie'], ['/browse', 'Browse'], ['/orders', 'Orders'], ['/profile', 'Profile']] as const;

export function Logo() {
  return <span className="font-display text-2xl font-extrabold leading-none tracking-tight">twiggy</span>;
}

export function Header({ signedIn = true }: { signedIn?: boolean }) {
  const path = usePathname();
  return (
    <header className="flex items-center justify-between gap-3 bg-leaf px-4 text-white sm:px-6">
      <Link href="/" className="flex min-h-14 items-center" aria-label="Twiggy home"><Logo /></Link>
      <nav className="flex" aria-label="Main">
        {signedIn
          ? PAGES.map(([href, name]) => (
              <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}
                className="flex min-h-14 items-center border-b-4 border-transparent px-2.5 pt-1 font-semibold text-white/85 hover:text-white aria-[current]:border-turmeric aria-[current]:text-white sm:px-4">
                {name}
              </Link>
            ))
          : <Link href="/login" className="flex min-h-14 items-center px-2 font-semibold hover:underline">Log in</Link>}
      </nav>
    </header>
  );
}
