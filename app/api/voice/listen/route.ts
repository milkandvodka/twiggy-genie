import { userRoute } from '@/lib/http';
import { listen } from '@/lib/voice';

/** The body is the recording itself. ?language= is en-IN or hi-IN. */
export const POST = userRoute(async ({ db, user, request }) =>
  listen(db, user, {
    audio: new Uint8Array(await request.arrayBuffer()),
    type: request.headers.get('content-type') ?? '',
    language: new URL(request.url).searchParams.get('language') as 'en-IN',
  }));
