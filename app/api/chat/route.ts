import { waitUntil } from '@vercel/functions';
import { createUIMessageStreamResponse } from 'ai';
import { chat } from '@/lib/genie/agent';
import { clearHistory, loadHistory } from '@/lib/genie/history';
import { readJson, userRoute } from '@/lib/http';

export const maxDuration = 120;

export const GET = userRoute(({ db, user }) => loadHistory(db, user.id));

export const POST = userRoute(async ({ db, user, request }) => {
  const body = (await readJson(request)) as { text?: string; confirmed?: unknown; spoken?: unknown } | null;
  const stream = await chat({ db, user, text: body?.text ?? '', confirmed: body?.confirmed === true, spoken: body?.spoken === true });
  return createUIMessageStreamResponse({
    stream,
    // A second reader keeps the turn going to its end, and saved, even if the browser closes.
    consumeSseStream: ({ stream }) => waitUntil(stream.pipeTo(new WritableStream())),
  });
});

export const DELETE = userRoute(async ({ db, user }) => {
  await clearHistory(db, user.id);
  return { ok: true };
});
