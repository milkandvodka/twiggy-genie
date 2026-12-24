import Link from 'next/link';
import { Page } from '@/components/Header';
import { Tracking } from '@/components/Tracking';
import { getDb } from '@/lib/db';
import { listOrders } from '@/lib/orders';
import { requireUser } from '@/lib/page-user';

export const metadata = { title: 'Orders' };

export default async function OrdersPage() {
  const orders = await listOrders(getDb(), await requireUser());
  const active = orders.find(o => o.status !== 'DELIVERED' && o.status !== 'CANCELLED');
  return (
    <Page width="max-w-xl">
        <h1 className="text-5xl">Your orders</h1>
        {orders.length ? (
          <ol className="mt-6 space-y-4">{orders.map(o => <li key={o.order_id}><Tracking initial={o} city={o === active} /></li>)}</ol>
        ) : (
          <div className="mt-8 text-center"><img src="/genie.webp" alt="" className="mx-auto h-64" /><p className="mb-4 mt-2 text-lg">You haven’t ordered yet.</p><Link href="/" className="btn-main">Ask Genie for something</Link></div>
        )}
    </Page>
  );
}
