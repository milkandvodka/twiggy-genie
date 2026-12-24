import { Chat } from '@/components/Chat';
import { Landing } from '@/components/Landing';
import { Workspace } from '@/components/Workspace';
import { getDb } from '@/lib/db';
import { loadHistory } from '@/lib/genie/history';
import { pageUser } from '@/lib/page-user';
import { canListen } from '@/lib/voice';

export default async function Home() {
  const user = await pageUser();
  if (!user) return <Landing />;
  return <Workspace><Chat name={user.name.split(' ')[0]} history={await loadHistory(getDb(), user.id)} canListen={canListen()} /></Workspace>;
}
