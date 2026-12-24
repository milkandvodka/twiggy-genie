'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useApi } from '@/lib/client';
import type { Cart } from '@/lib/schemas';
import { Book, Person, Pot, Scooter } from './icons';

const PAGES = [['/', 'Genie', Pot], ['/browse', 'Menus', Book], ['/orders', 'Orders', Scooter], ['/profile', 'You', Person]] as const;

export function Logo() {
  return <span className="font-display text-3xl font-extrabold leading-none tracking-tight text-ink">twiggy</span>;
}

export function Header({ signedIn = true }: { signedIn?: boolean }) {
  const path = usePathname();
  return (
    <header className={`shrink-0 items-center justify-between gap-3 px-4 py-2 sm:px-6 ${signedIn ? 'hidden lg:flex' : 'flex'}`}>
      <Link href="/" className="flex min-h-12 items-center" aria-label="Twiggy home"><Logo /></Link>
      {signedIn ? (
        <nav className="flex gap-1" aria-label="Main">
          {PAGES.map(([href, name, Icon]) => (
            <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}
              className="flex min-h-12 items-center gap-2 rounded-full px-5 font-display text-lg font-bold transition-colors hover:bg-white/45 aria-[current]:bg-ink aria-[current]:text-white">
              <Icon className="size-5" />{name}
            </Link>
          ))}
        </nav>
      ) : path !== '/login' && <Link href="/login" className="btn-quiet">Log in</Link>}
    </header>
  );
}

/** The same places on a phone, within reach of a thumb. The cart is one of them there. */
export function BottomNav({ onCart, cartOpen = false }: { onCart?: () => void; cartOpen?: boolean }) {
  const path = usePathname();
  const { data: cart } = useApi<Cart>('/api/cart');
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  const look = 'flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-sm font-semibold text-ink-soft aria-[current]:text-rani-deep';
  const cartIcon = (
    <>
      <span className="relative">
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" aria-hidden="true"><path d="M6 3.5h12V20.5l-3-2-3 2-3-2-3 2Z" /><path d="M9.5 8.5h5M9.5 12.5h5" strokeLinecap="round" /></svg>
        {count > 0 && <span key={count} className="bump absolute -right-3 -top-2 grid min-w-5 place-items-center rounded-full bg-rani px-1 text-xs font-bold text-white">{count}</span>}
      </span>
      Cart
    </>
  );
  return (
    <nav className="z-40 flex shrink-0 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Main">
      {PAGES.slice(0, 2).map(link)}
      {onCart
        ? <button className={look} onClick={onCart} aria-expanded={cartOpen} aria-current={cartOpen || undefined}>{cartIcon}</button>
        : <Link href="/?cart" className={look}>{cartIcon}</Link>}
      {PAGES.slice(2).map(link)}
    </nav>
  );
  function link([href, name, Icon]: (typeof PAGES)[number]) {
    return <Link key={href} href={href} className={look} aria-current={path === href && !cartOpen ? 'page' : undefined}><Icon />{name}</Link>;
  }
}

/** A page that isn't about ordering: one column on the same marigold frame. */
export function Page({ children, width = 'max-w-3xl' }: { children: React.ReactNode; width?: string }) {
  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-marigold">
      <Header />
      <main className="relative min-h-0 flex-1 overflow-y-auto bg-pista lg:rounded-t-[2.5rem]">
        <div className={`mx-auto px-4 py-8 sm:px-6 lg:py-12 ${width}`}>{children}</div>
      </main>
      <BottomNav />
    </div>
  );
}
