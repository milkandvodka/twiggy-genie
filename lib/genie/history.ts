import type { UIMessage } from 'ai';
import type { Db } from '../db';

/** One running conversation per user. */
export async function loadHistory(db: Db, userId: string, limit = 30): Promise<UIMessage[]> {
  const rows = await db.query<UIMessage>(
    'select id, role, parts from chat_messages where user_id = $1 order by seq desc limit $2', [userId, limit],
  );
  return rows.reverse();
}

/** What the user has typed in this conversation today, oldest first. */
export async function recentUserTexts(db: Db, userId: string): Promise<string[]> {
  const rows = await db.query<{ parts: UIMessage['parts'] }>(
    `select parts from chat_messages where user_id = $1 and role = 'user' and created_at > now() - interval '12 hours' order by seq`, [userId],
  );
  return rows.map(r => r.parts.map(p => (p.type === 'text' ? p.text : '')).join(' '));
}

export async function saveMessage(db: Db, userId: string, message: UIMessage): Promise<void> {
  if (!message.parts.length) return;
  await db.query('insert into chat_messages (user_id, id, role, parts) values ($1, $2, $3, $4)',
    [userId, message.id, message.role, JSON.stringify(message.parts)]);
}

export async function clearHistory(db: Db, userId: string): Promise<void> {
  await db.query('delete from chat_messages where user_id = $1', [userId]);
}
