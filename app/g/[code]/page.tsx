import { GroupTable } from '@/components/GroupTable';
import { Logo } from '@/components/Header';

export const metadata = { title: 'Group order', robots: { index: false } };

export default async function GroupPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <>
      <header className="flex min-h-14 items-center bg-leaf px-6 text-white"><Logo /></header>
      <GroupTable code={(await params).code} />
    </>
  );
}
