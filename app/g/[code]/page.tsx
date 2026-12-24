import { GroupTable } from '@/components/GroupTable';
import { Logo } from '@/components/Header';

export const metadata = { title: 'Group order', robots: { index: false } };

export default async function GroupPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <>
      <header className="flex min-h-16 items-center bg-marigold px-6"><Logo /></header>
      <GroupTable code={(await params).code} />
    </>
  );
}
