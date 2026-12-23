import Link from 'next/link';
import { Header } from '@/components/Header';
import { Tracking } from '@/components/Tracking';
import { getDb } from '@/lib/db';
import { listOrders } from '@/lib/orders';
import { requireUser } from '@/lib/page-user';

export const metadata = { title: 'Orders' };

export default async function OrdersPage() {
  const orders = await listOrders(getDb(), await requireUser());
  return (
    <>
      <Header />
      <main className="mx-auto max-w-2xl px-4 py-8">
        <h1 className="text-4xl">Your orders</h1>
        {orders.length ? (
          <ol className="mt-6 space-y-4">{orders.map(o => <li key={o.order_id}><Tracking initial={o} /></li>)}</ol>
        ) : (
          <p className="mt-4 text-ink-soft">You haven’t ordered yet. <Link href="/" className="btn-text">Ask Genie for something</Link></p>
        )}
      </main>
    </>
  );
}
