import { Browse } from '@/components/Browse';
import { Workspace } from '@/components/Workspace';
import { requireUser } from '@/lib/page-user';

export const metadata = { title: 'Browse' };

export default async function BrowsePage() {
  await requireUser();
  return <Workspace><Browse /></Workspace>;
}
