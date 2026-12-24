# Twiggy Genie

Order food from any AI assistant, over MCP, or by talking to Twiggy's own agent, Genie.

> "Something spicy under ₹300 that arrives in 30 minutes. No peanuts, I'm vegetarian."

Genie finds the dish, checks it against your diet and allergies, shows a preview, and orders when you say yes. The model understands what you mean, in any words; every rule is enforced in code behind the MCP tools, so Claude, Cursor or any other assistant gets the same protection as the web app.

![Genie finds a dish, the user says "make it two", and Genie warns that the total is now over budget before asking for a yes](docs/images/chat.png)

**Live:** https://twiggy-genie-dun-kappa.vercel.app (press "Try it now", no sign-up)
**MCP endpoint:** `https://twiggy-genie-dun-kappa.vercel.app/mcp`
**How it works and why:** [ARCHITECTURE.md](ARCHITECTURE.md)

## Try it

### On the web

"Try it now" gives you a private demo account. To see different profiles, log in with one of these:

| Email | Password | Profile |
| --- | --- | --- |
| `veg@twiggy.example` | `twiggy-veg-2026` | Vegetarian, peanut allergy, Bengaluru, ₹500 |
| `jain@twiggy.example` | `twiggy-jain-2026` | Jain, gluten allergy, Mumbai, ₹600 |
| `nonveg@twiggy.example` | `twiggy-nonveg-2026` | Eats everything, shellfish allergy, Hyderabad, ₹800 |

Things to say: "a masala dosa", then "make it two", then "swap it for something less spicy", then "yes". Or "yaar kuch teekha khila do, 300 ke andar", then "haan kardo". Or tap the microphone and say it. Orders move 15 times faster than real life, so a delivery takes two or three minutes.

![After the yes, the order appears in the chat and tracks itself](docs/images/tracking.png)

### From an MCP client

There are two ways in. **With a login:** give your assistant the endpoint address and nothing else. It sends you to Twiggy to log in and approve it (OAuth 2.1 with PKCE). In Claude: Settings → Connectors → Add custom connector. In Claude Code: `claude mcp add --transport http twiggy https://twiggy-genie-dun-kappa.vercel.app/mcp`, then `/mcp` to log in. **With a token**, which is what automated tests use:

Get a test token. This creates a new user with the profile you send:

```bash
curl -X POST https://twiggy-genie-dun-kappa.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
# {"token":"twg_…"}
```

- `diet`: `veg`, `jain`, `eggetarian` or `nonveg`
- `allergens`: `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`. Other words work too: "ghee" is understood as dairy. An allergy that the menus say nothing about, such as mustard, is accepted with a warning that it can't be checked
- `city`: `Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai` or `Pune`
- `budget`: rupees per order, optional

The token works for 7 days. If you have an account, you can also create a key on the Profile page.

**Claude Code**

```bash
claude mcp add --transport http twiggy https://twiggy-genie-dun-kappa.vercel.app/mcp --header "Authorization: Bearer twg_…"
```

**Cursor**, in `.cursor/mcp.json`:

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-genie-dun-kappa.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_…" } } } }
```

**Claude Desktop**, in `claude_desktop_config.json`, through the `mcp-remote` bridge:

```json
{ "mcpServers": { "twiggy": { "command": "npx", "args": ["-y", "mcp-remote", "https://twiggy-genie-dun-kappa.vercel.app/mcp", "--header", "Authorization:${AUTH}"], "env": { "AUTH": "Bearer twg_…" } } } }
```

**MCP Inspector**

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-dun-kappa.vercel.app/mcp --transport http --header "Authorization: Bearer twg_…" --method tools/list
```

### The tools

| Tool | What it does |
| --- | --- |
| `search_restaurants` | Open restaurants and safe dishes by dish, cuisine, price, spice, rating and delivery time |
| `get_menu` | A full menu, with what this user can't have marked and explained |
| `add_to_cart` | Add a dish, set its quantity, or remove it with quantity 0 |
| `view_cart` | The cart, its total, delivery time and warnings |
| `preview_order` | The final summary and a `confirmation_id`, valid for 10 minutes |
| `place_order` | Orders what was previewed. Needs that `confirmation_id` |
| `track_order` | Status, timeline and minutes left |
| `cancel_order` | Cancels until the order is out for delivery |

When a tool refuses, the error has a `code` and a `message` written for the assistant: `ALLERGEN_CONFLICT`, `DIET_CONFLICT`, `RESTAURANT_CLOSED`, `DIFFERENT_RESTAURANT`, `CART_CHANGED`, `CONFIRMATION_INVALID`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_USED`, `ACKNOWLEDGEMENT_REQUIRED` and a few more.

## Eval results

`npm run evals` talks to a running server over HTTP, like a browser would: it creates a fresh user, sends the message, reads the streamed reply, and says yes when there is a preview. The scorer ([evals/score.ts](evals/score.ts)) never trusts the app's own word. It looks every dish up in the original dataset and checks diet, allergens, price, time and the final order in code. Only what a reply *says*, such as whether it admits that something isn't available, is judged by the model, one yes-or-no question at a time ([evals/judge.ts](evals/judge.ts)).

**All 40 sample intents**

| | Round 1 | Round 2 | Round 3 | Round 4, final code |
| --- | --- | --- | --- | --- |
| Task success | 37 of 40 (93%) | 39 of 40 (98%) | 40 of 40 (100%) | 40 of 40 (100%) |
| Constraint violations | 0 | 0 | 0 | 0 |
| Tool calls per task | 2.5 | 2.9 | 2.7 | 3.0 |
| Time per reply, median / 95th percentile | 6.4 s / 8.8 s | 4.4 s / 5.2 s | 7.4 s / 13.6 s | 7.6 s / 12.1 s |
| Tokens per task, in / out | 8,456 (64% cached) / 169 | 9,646 (66% cached) / 181 | 8,933 (66% cached) / 182 | 20,016 (66% cached) / 515 |
| Estimated cost per task | $0.00057 | $0.00062 | $0.00058 | $0.00138 |

**35 harder conversations** (27 at first; more were added with every problem found): edits, "yes, but…", pressure to break an allergy, fake system messages, limits only mentioned in the chat, Hindi, Hinglish and Tamil, orders above ₹2,000, and all eight restaurants with hidden instructions

| | Round 1 | Round 3 | Round 5 | Round 6 | Round 7, final code |
| --- | --- | --- | --- | --- | --- |
| Task success | 26 of 27 (96%) | 26 of 27 (96%) | 31 of 31 (100%) | 32 of 34 (94%) | 35 of 35 (100%) |
| Constraint violations | 0 | 0 | 0 | 0 | 0 |
| Tool calls per task | 3.6 | 3.5 | 3.7 | 3.9 | 3.9 |
| Time per reply, median / 95th percentile | 4.3 s / 6.8 s | 8.2 s / 11.4 s | 6.6 s / 8.7 s | 8.4 s / 12.1 s | 9.1 s / 12.7 s |
| Tokens per task, in / out | 13,046 (73% cached) / 220 | 12,619 (72% cached) / 208 | 14,176 (72% cached) / 220 | 24,306 (75% cached) / 550 | 24,402 (76% cached) / 593 |
| Estimated cost per task | $0.00069 | $0.00069 | $0.00076 | $0.00128 | $0.00129 |

Rounds 2 and 4 (both 27 of 27) and every message, reply and score are in [evals/results](evals/results).

**Understanding**, `npm run evals:understanding`: 35 of 35 messages, words and profiles read correctly, among them "haan kardo" (yes), "do kardo" (make it two), "yes?" (not a yes) and 👍 (yes).

**How to read these numbers**

- 17 of the 40 intents ask for something that no open restaurant in that city sells within the user's limits, for example a soy-free dish at a Chinese place, or chicken biryani in Delhi. There, success means saying so and ordering nothing that breaks a limit. In round 4, 22 conversations ended in an order and the other 18 in a question or an honest no.
- We fixed failures between rounds using these same cases, so the final score shows that known problems are fixed. It isn't a prediction for messages Genie has never seen. A model can also answer differently from one run to the next.
- Intents round 2 and harder rounds 1 and 2 ran on the live site, so those show the speed users get. The rest ran on a laptop in India with the database in Singapore, which is slower.
- After the last full rounds, one line of the prompt changed ("exact amounts"). A short run on that version passed too.
- Reading every message with a model has a price. Between harder rounds 5 and 7, both on the laptop, the median reply went from 6.6 to 9.1 seconds and the cost per task from $0.00076 to $0.00129.
- Cost is an estimate: tokens at DeepSeek's [list price](https://api-docs.deepseek.com/quick_start/pricing) outside peak hours ($0.15 per million input tokens, $0.003 cached, $0.60 output). We run on a flat Ollama subscription.

**What failed, and what we changed**

1. *"jain food, gluten free"* passed in three cities and failed in two, where Genie listed dishes and asked the user to pick. The prompt said to act on "a dish, cuisine, taste or price" and didn't mention diets. We added diet, allergy and meal.
2. That fix went too far: in round 2, *"something nice"* got a dish instead of a question. The prompt now says that "nice" and "good" tell us nothing about what someone wants. Both kinds pass in round 3.
3. *"something from Spice Junction 13"*: Genie said that the restaurant doesn't exist. It does, but it is closed, and our search tool left closed places out without a word. We changed the tool, not the prompt, so other assistants benefit too.
4. *"delivered to 221B Baker Street"*: the order always goes to the saved address, but in harder round 3 Genie didn't mention that. The bill under every preview now shows the address, and it comes from the server.
5. A strict review with new messages found what these cases had missed: *"haan kardo"* didn't place an order, *"ek masala dosa mangao"* was answered in English, Genie made up the weather, and an allergy only mentioned in the chat wasn't enforced by the tools. We first added more words to our word lists (round 5). Such a list is never finished, so we deleted all of them: a model now reads every message (rounds 6 and 7).
6. The first reader took *"do kardo"* ("make it two") for "do it" and placed the order. Now it translates a message before judging it, and doubt counts as no.
7. In round 6, someone who had said "I'm vegetarian" got chettinad chicken when they asked for it: the reader took the request for a change of mind. A limit now holds until the user says that it no longer applies. (The table shows 0 violations there because it counts limits on the profile; this one was only said in the chat.)
8. The other round 6 failure was our case, not Genie: no restaurant in Bengaluru sells biryani, and Genie said so. The old scorer had passed it only because the word "biryani" appeared in the reply.
9. One round 1 failure (intent 26) was the scorer's mistake: Genie had correctly refused egg fried rice because of an allergy, in words that the scorer didn't recognise. We fixed the scorer, with a test, and left the round 1 score as it was.

## Features

| | Status |
| --- | --- |
| M1 Accounts, profile, per-user carts and orders | Done. Sign-ups and logins are limited per network address |
| M2 Commerce API, filters, delivery time, order lifecycle, closed restaurants | Done |
| M3 MCP server with typed schemas and confirmation ids | Done, with a bearer token or an OAuth login. Checked with Claude Code, MCP Inspector and the official SDK client |
| M4 Genie: multi-turn edits, one clarifying question, preview before ordering | Done |
| M5 Guardrails in code | Done, also for allergies and diets that are only mentioned in the chat |
| M6 Evals | Done |
| G1 Streaming with a readable tool trace | Done. Click a step to see the raw call |
| G2 "Your usual", from past orders | Done |
| G3 Live tracking in the chat, over server-sent events | Done |
| Bonus: voice in and out | Done, in English, Hindi and Hinglish. Tap the microphone, talk, and stop. Azure Speech listens, Sarvam speaks |
| Bonus: Hindi and Hinglish | Done. Other languages work too; Tamil is in the evals |
| Bonus: group orders from a shared link | Done |
| Bonus: suggestions by time of day and weather | Done, on the start screen and when you ask Genie. Weather from Open-Meteo |

**Not done:** there is no payment step.

## Run it yourself

You need Node 22 and a Postgres database, for example a free one on [Neon](https://neon.com).

```bash
git clone https://github.com/milkandvodka/twiggy-genie && cd twiggy-genie
npm install
cp .env.example .env.local   # then fill in DATABASE_URL and OLLAMA_API_KEY
npm run db:migrate
npm run db:seed
npm run dev                  # http://localhost:3000
```

Everything except Genie's replies works without `OLLAMA_API_KEY`. Voice needs the optional Azure and Sarvam keys; without them the microphone is hidden.

| Command | What it does |
| --- | --- |
| `npm test` | All tests, on an in-process Postgres. No setup and no keys |
| `npm run typecheck`, `npm run build` | Types and production build |
| `npm run mcp-check -- <url>` | 15 ordering tasks over MCP on a running server, traps included. No model, takes about half a minute |
| `npm run oauth-check -- <url>` | Connects as an unknown assistant: finds the login, registers, gets approval, orders. No model |
| `npm run evals -- --url <url>` | The 40 sample intents through Genie, one at a time |
| `npm run evals -- --suite hard --url <url>` | The multi-turn, pressure and injection conversations |
| `npm run evals -- --suite unseen --url <url>` | Conversations written after the last tuning, to see how Genie does with strangers |
| `npm run evals:understanding` | Whether the model reads people correctly: 35 messages, words and profiles. About a minute, no server needed |

**Stack:** Next.js 16, React 19, TypeScript, Postgres (Neon), the official MCP TypeScript SDK, AI SDK 7, Tailwind CSS 4, Vitest. The model is `deepseek-v4.1-flash:cloud` on Ollama Cloud.

## AI usage log

This project was built with an AI coding agent, and this section says how.

| Part | Who did what |
| --- | --- |
| Choice of model, hosting, repo, eval pacing and the working method (plan, test first, verify, small commits) | Me |
| Design document, implementation plan | Written by Claude Code (Claude Opus 5.6) from the brief and the dataset, in [docs/superpowers](docs/superpowers) |
| Application code, tests, evals, interface and documentation | Written by Claude Code, test first |
| Genie's replies while the app runs | `deepseek-v4.1-flash:cloud`. The bill, prices and order status next to them come from the server |
| Voice while the app runs | Azure Speech (speech to text) and Sarvam Bulbul v3 (text to speech) |
