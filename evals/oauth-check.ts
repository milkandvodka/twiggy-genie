/**
 * Connects like Claude or ChatGPT do, knowing nothing but the MCP address: finds the login, registers, gets the user's
 * approval, swaps the code for a token, and orders. Uses the official MCP client. No model is involved.
 *
 *   npm run oauth-check -- https://your-deployment
 */
import { Client, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/client';

const base = new URL(process.argv[2] ?? 'http://localhost:3000').origin;
const redirectUrl = 'http://localhost:4567/callback';
const saved: Record<string, any> = {};
let sentTo: URL | undefined;
const provider: OAuthClientProvider = {
  redirectUrl,
  clientMetadata: { client_name: 'OAuth check', redirect_uris: [redirectUrl], grant_types: ['authorization_code'], response_types: ['code'], token_endpoint_auth_method: 'none' },
  clientInformation: () => saved.client,
  saveClientInformation: v => void (saved.client = v),
  tokens: () => saved.tokens,
  saveTokens: v => void (saved.tokens = v),
  redirectToAuthorization: url => void (sentTo = url),
  saveCodeVerifier: v => void (saved.verifier = v),
  codeVerifier: () => saved.verifier,
  saveDiscoveryState: v => void (saved.discovery = v),
  discoveryState: () => saved.discovery,
};
const transport = () => new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { authProvider: provider });
const step = (ok: unknown, what: string) => {
  console.log(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) process.exit(1);
};

const first = transport();
const refused = await new Client({ name: 'oauth-check', version: '1.0.0' }).connect(first).then(() => null, e => e);
step(refused instanceof UnauthorizedError && sentTo?.origin === base, `without a token, the client is sent to ${sentTo?.origin}${sentTo?.pathname}`);

const login = await fetch(`${base}/api/auth/demo`, { method: 'POST' });
const cookie = login.headers.get('set-cookie')!.split(';')[0];
const page = await fetch(sentTo!, { headers: { cookie } }).then(r => r.text());
step(page.includes('OAuth check') && page.includes('Allow'), 'the user sees who is asking');

const approved = await fetch(`${base}/api/oauth/approve`, { method: 'POST', headers: { cookie }, body: JSON.stringify(Object.fromEntries(sentTo!.searchParams)) }).then(r => r.json());
const back = new URL(approved.to);
step(back.href.startsWith(redirectUrl) && back.searchParams.get('state') === sentTo!.searchParams.get('state'), 'approval leads back to the client');

await first.finishAuth(back.searchParams);
step(saved.tokens?.access_token, 'the code becomes a token');

const client = new Client({ name: 'oauth-check', version: '1.0.0' });
await client.connect(transport());
const call = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })).structuredContent as any;
step((await client.listTools()).tools.length === 8, 'eight tools are there');
const found = await call('search_restaurants', { dish: 'dosa' });
await call('add_to_cart', { dish_id: found.restaurants[0].matching_dishes[0].id });
const { confirmation_id } = await call('preview_order');
step((await call('place_order', { confirmation_id })).status === 'PLACED', 'and an order goes through');
process.exit(0);
