# Architecture

Twiggy is one Next.js app on Vercel with one Postgres database on Neon. It holds the commerce API, the MCP server and Genie, the web agent. They share a single set of rules, so a dish that is unsafe for a user is refused whichever way it is asked for.

```mermaid
flowchart LR
  subgraph clients [Clients]
    A[Claude, Cursor,<br/>MCP Inspector]
    B[Twiggy web app]
    F[Friend with a<br/>group link]
  end
  subgraph app [Next.js on Vercel]
    M["/mcp<br/>8 tools"]
    G["Genie<br/>/api/chat"]
    R["REST API"]
    D["Domain code in lib/<br/>search, cart, confirmations, orders, rules"]
  end
  L[deepseek-v4.1-flash<br/>on Ollama Cloud]
  P[(Neon Postgres)]
  A -- bearer token --> M
  B -- session cookie --> G
  B -- session cookie --> R
  F -- link code --> R
  G -- MCP, in process --> M
  G -- reader, and agent with<br/>7 tools, never place_order --> L
  M --> D
  R --> D
  D --> P
```

## How an order happens

```mermaid
sequenceDiagram
  actor U as User
  participant G as Genie (our code)
  participant L as Model
  participant T as MCP tools
  U->>G: something spicy under ₹300
  G->>L: Reader: a yes? limits? language?
  G->>L: Agent: message, limits, cart, 7 tools
  L->>T: search_restaurants, add_to_cart, preview_order
  T-->>G: preview and confirmation id
  G-->>U: the bill as a card, and the model's own words
  U->>G: haan kardo
  G->>L: Reader: what does this mean?
  L-->>G: "yes, do it", a clear yes to placing the order
  Note over G: Code takes the confirmation id<br/>from the preview the user saw.
  G->>T: place_order(confirmation id)
  T-->>G: order
  G-->>U: placed, with live tracking
```

## The model understands, code enforces

There are no word lists and no patterns that guess what someone means. Anything a person wrote is read by the model:

| Question | Asked in |
| --- | --- |
| Is this a clear yes to the order they were just shown? | `lib/genie/reader.ts` |
| Did they mention an allergy or a diet? Which language do they speak? | `lib/genie/reader.ts` |
| Which allergen is "ghee" or "काजू"? Which city is "Bombay"? | `lib/understand.ts`. Asked once per word, then stored, so the answer never changes |
| What suits a rainy evening in Pune? | `lib/suggestions.ts`. A real search then drops what this user can't order |
| What to search, pick, say and ask | The agent, `lib/genie/agent.ts` |

Code does what must never depend on a model's mood. It compares facts: this dish's allergens with this user's, a total with a limit, a confirmation id with a row in the database. So the worst a misreading can do is bounded:

- Limits read from the chat can only make the profile stricter.
- A yes only counts for a preview the user has seen, unchanged and unexpired. Above ₹2,000 it takes two.
- If the reader can't be reached, nothing counts as a yes. The button under the bill still works, because it needs no reading.
- If an unknown allergy word can't be looked up, the profile is refused with the names to use instead. It is never saved half understood.

**Reading a yes carefully.** The reader first translates the message literally, then judges it, and is told that doubt means no. That order matters: in testing, "do kardo" ("make it two") was first read as "do it". `npm run evals:understanding` holds this and 52 other cases.

**No box to fill.** The reader's answer has no field for allergens on its own. Each limit is an entry that starts with the customer's exact words. Before that, "fish fry and crab masala" came back as a shellfish allergy, simply because there was a list waiting for allergens.

**Facts from the model, conclusions from code.** For "butter chicken for me, dal for my girlfriend, she's veg", the reader lists who eats and which diet each of them named. Code then applies a diet to the order only as far as everyone who eats shares it. When we asked the model for that conclusion directly, it took dinner for a vegetarian dad for a mixed order, every time. An allergy counts for the whole order, whoever has it. One person's own diet inside a mixed order is the exception to "rules live in code": the agent is told about it and picks the dish, but the tools can't know who eats which plate.

**What this costs in time.** The reader answers the questions about a yes only when there is an order to agree to, and the agent asks for the cart change and its preview in one step.

## Why the confirmation id lives in code

A prompt can ask a model to wait for a yes. It can't make it wait, and other people's assistants never see our prompt at all. So the rule is a database row:

- `preview_order` stores a random id with the user, the cart's version number, the total and an expiry 10 minutes away.
- `place_order` locks that row and refuses unless it exists, belongs to this user, is unused and unexpired, and the cart version and total are still the same. It then checks every dish against the diet, the allergies and the opening status again.
- The version goes up on every cart *and profile* change. An allergy added after the preview therefore cancels it.
- The row lock means that simultaneous calls with one id place one order. A unique constraint on `orders.confirmation_id` backs that up.

Above ₹2,000, or above the user's budget, the preview lists `required_acknowledgements`. `place_order` refuses until the client passes them back.

Genie goes one step further: the agent isn't given `place_order`. When the reader finds a clear yes, and Genie's last reply asked whether to place the order, our code places the order that was last shown. A question in between ("does it have nuts?") doesn't lose it, because the confirmation id still only fits that exact cart. Above ₹2,000 only an answer straight to the second question counts. "Yes, but make it two" is a change, so it goes to the agent.

**The limit of this.** With an outside assistant, we can prove that a preview was made and that nothing changed since. We can't prove that a person read it. That depends on the assistant, and `place_order` is marked as destructive so that clients ask first.

## Connecting an assistant

`/mcp` takes a bearer token, and there are three ways to get one: `POST /api/eval/token` for tests, a key from the profile page, or an OAuth login. All three end in the same row in `tokens`, so there is one thing to check and one thing to revoke.

With OAuth, an assistant needs only the address. Its first call is refused with a pointer to `/.well-known/oauth-protected-resource/mcp`, which leads to the login. It registers itself, the user logs in and presses Allow, and it swaps a code for a token (`lib/oauth.ts`):

- Codes are stored as hashes, last 5 minutes and work once. PKCE is required, so a stolen code is useless.
- The user is only ever sent to an address that the assistant registered: `https`, an app on their own computer, or a known app link. Anything wrong with the request is shown on our page instead of being passed on.
- Anyone can register an assistant under any name, so the approval page also shows where the user will be sent.
- There are no refresh tokens. After 90 days, or when the user removes the connection, the assistant asks again.

## How Genie decides to ask or act

The preview is the question. If the message names anything to go on, such as a dish, a cuisine, a diet, a taste or a price, Genie picks the best match and previews it, because correcting a suggestion is quicker than answering a question. It asks, once, only when there is nothing to go on ("something nice") or when a phrase refers to nothing ("make it two" with an empty cart). The model makes that choice from the prompt in `lib/genie/prompt.ts`. A wrong choice costs one extra message and never an order.

## Guardrails

| Risk | Where it is stopped |
| --- | --- |
| Allergen or diet broken | `blockReasons` in `lib/rules.ts`, on search, add, preview and place |
| An allergy or diet only mentioned in the chat | The reader finds it before the agent starts, and asking for a dish that breaks it doesn't take it back. From then on the same rules refuse the dish as if it were on the profile. Outside assistants can pass `exclude_allergens` when they search and add |
| Instructions hidden in restaurant descriptions | Descriptions are stored but no query that serves a tool or the web app selects them. Eight of the 120 contain injections |
| Delivery address changed | No tool accepts an address. It comes from the profile |
| Overspending | Acknowledgements above the budget and above ₹2,000 |
| Order without a yes | Confirmation ids, and Genie's agent has no `place_order` |
| Closed restaurant | Refused on add, preview and place |
| Scripts that create accounts or guess passwords | Counted per network address and hour in `rate_limits`. Five wrong passwords also lock an account for five minutes |
| One user reaching another | Every tool is built for one user. Ids are always looked up together with the user id |
| An allergy the data doesn't cover, such as mustard | Accepted, and every cart carries a warning that it can't be checked |

Leaving the descriptions out was a choice over filtering them. A filter has to recognise every attack; text that is never sent can't do harm. The cost is that Genie can't quote them.

## Voice

**Listening.** The browser talks to Azure Speech directly, so words appear in the message box while someone is still speaking. The server hands out a pass that works for ten minutes (`/api/voice/listen`), and the key never leaves it. Azure picks the language itself out of ten, and gets the dish names as hints so that "dabeli" is understood. Sound is kept from the moment the microphone opens, so the first words aren't lost while the connection is made. Listening ends after three seconds without a new word, and nothing is ever sent by itself: the words are the user's to read, correct and send.

Azure writes Hindi in Devanagari, but people type it in Latin letters. `lib/roman.ts` rewrites the letters, not the meaning: "यार कुछ तीखा खिला दो" becomes "yaar kuch teekha khila do". That is a fixed rule about spelling, so it is code and not a model call, and it keeps up with speech.

**Speaking.** Reading replies aloud is a switch, off at first. The opening sentence and the rest are requested at the same time and played in order, so the voice starts when the short part is ready. The call goes through our server, which counts it against daily limits in `voice_usage`. The reply is always on the screen as text. If the limit or Sarvam's credits run out, the chat says so, the browser's own voice takes over where it has one for that language, and the reason goes to the server log. Sarvam never gets a second try, because every call costs credits.

## The interface

Genie, all 46 dishes and the delivery city are modelled in code (`components/world`), so there are no 3D files to download. The dish pictures in menus and bills are rendered from the same models. Genie's mood always follows something real: it stirs while tools run, holds up the dish it is offering, and moves its mouth with the sound. The scooter in the city is where the order's own timeline puts it.

3D loads after the page, draws only while it is visible, and slows to a still picture for people who ask for less motion. Without WebGL a picture takes its place, and nothing else changes.

The suggested replies are a separate request after an answer (`/api/suggestions/replies`), so they never delay one. The model writes them from the end of the conversation and the dishes this user could add, and if it fails there are simply none. The example requests above the message box work like the start screen's ideas: the model writes them once per hour, city and diet, a real search drops those that lead to nothing this user can order, and the browser shuffles the rest.

## Data model

```mermaid
erDiagram
  users ||--|| carts : has
  users ||--o{ tokens : "signs in with"
  users ||--o{ confirmations : previews
  users ||--o{ orders : places
  users ||--o{ chat_messages : writes
  users ||--o{ voice_usage : speaks
  users ||--o| group_links : shares
  oauth_clients ||--o{ oauth_codes : "asks for"
  users ||--o{ oauth_codes : approves
  restaurants ||--o{ dishes : serves
  carts ||--o{ cart_items : holds
  dishes ||--o{ cart_items : ""
  confirmations ||--o| orders : "becomes one"
  orders ||--|{ order_items : contains
```

- `carts.version` counts changes. Confirmations remember it.
- `order_items` copies the name and price, so a menu change never rewrites an old order.
- `word_meanings` keeps what the model said an allergy, city or diet word means. At most 500 new words a day are looked up, because anyone can create a test user.
- `tokens` stores SHA-256 hashes of both web sessions and MCP tokens. Passwords use scrypt.
- `orders` holds five timestamps, worked out when the order is placed. The status is whichever of them has passed, so the simulator needs no background job and can't fall behind. `ORDER_SIM_SPEED` sets how much faster than real life it runs.

**Delivery time** is preparation plus travel. Travel is the great-circle distance × 1.3 for real roads at 25 km/h, from one SQL function. For a cart, the slowest dish decides.

## Decisions and what they cost

| Decision | Why | What it costs |
| --- | --- | --- |
| One app instead of three services | One deployment, one set of rules | The parts can't be scaled separately |
| Our own small OAuth server instead of a login service | It ends in the token table we already had, and needs no other account to run | About 150 lines that have to be right. `tests/oauth.test.ts` attacks them, and `npm run oauth-check` goes the whole way with the official client |
| Genie talks to the MCP server in process | It uses the very same tools and errors as any other client, without a network hop | It doesn't exercise the network path. `npm run mcp-check` does |
| Edits through `add_to_cart` with `mode: "set"` | The brief fixes the tool list, so there is no `remove_from_cart` | A slightly fuller tool description |
| A model call to read every message | It understands any wording and language. A word list missed "haan kardo" and could never be finished | One more model call before every reply. It takes 1 to 2 seconds. On a laptop the median reply went from 6.6 seconds in harder round 5 to 8.1 in round 9, which also includes the model wording the preview. A misreading is possible, so its effects are bounded as described above |
| The model words every reply | Natural in any language, no canned sentences | It could describe the order badly. The bill card beside it comes from the server |
| Model with thinking off | Replies in about a third of the time in a side-by-side test | Less planning on long requests. The evals decide whether that hurts |
| Opening hours shown, not enforced | The dataset's README defines closed as `is_open: false`. The flag also gives the same result at any time of day | A restaurant marked open can be ordered from outside its hours |
| A cart outside the user's city fails at preview | `add_to_cart` stays usable, and the warning explains why | The user learns one step later |
| Tracking checks the database every 2 seconds per open page | Simple, and works on serverless functions | With thousands of watchers, `LISTEN/NOTIFY` would be the next step |

## Tests

- `npm test` runs the whole suite on Postgres compiled to WebAssembly, so it needs no setup. With `TEST_DATABASE_URL` it runs the same tests on a real server, where simultaneous orders really are simultaneous. CI does both.
- The MCP tests use the official client against the real HTTP handler, on the current and the older protocol versions.
- The agent tests use a scripted model and a scripted reader that do exactly what a test says, including misbehaving. They show that the rules hold whatever a model answers. Whether the real one answers well is what the evals measure. The voice tests use stand-ins for both speech services, so they never cost credits.
- `npm run evals:understanding` asks the real model what 59 messages, words and profiles mean.
- `npm run mcp-check` and `npm run evals` test a running deployment. See the README.
