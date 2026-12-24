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
  G -- 7 tools, never place_order --> L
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
  G->>L: message, profile, cart, 7 tools
  L->>T: search_restaurants, add_to_cart, preview_order
  T-->>G: preview and confirmation id
  G-->>U: dishes, total, time. "Shall I place this order?"
  U->>G: yes
  Note over G: Code checks that this is a plain yes<br/>right after a preview. No model involved.
  G->>T: place_order(confirmation id)
  T-->>G: order
  G-->>U: placed, with live tracking
```

## Why the confirmation id lives in code

A prompt can ask a model to wait for a yes. It can't make it wait, and other people's assistants never see our prompt at all. So the rule is a database row:

- `preview_order` stores a random id with the user, the cart's version number, the total and an expiry 10 minutes away.
- `place_order` locks that row and refuses unless it exists, belongs to this user, is unused and unexpired, and the cart version and total are still the same. It then checks every dish against the diet, the allergies and the opening status again.
- The version goes up on every cart *and profile* change. An allergy added after the preview therefore cancels it.
- The row lock means that simultaneous calls with one id place one order. A unique constraint on `orders.confirmation_id` backs that up.

Above ₹2,000, or above the user's budget, the preview lists `required_acknowledgements`. `place_order` refuses until the client passes them back.

Genie goes one step further: its model isn't given `place_order`. When the user's whole message is a plain yes (`lib/genie/confirm.ts`), and the previous reply ended with a preview, our code places the order. "Yes, but make it two" is not a plain yes, so it goes to the model as a change.

**The limit of this.** With an outside assistant, we can prove that a preview was made and that nothing changed since. We can't prove that a person read it. That depends on the assistant, and `place_order` is marked as destructive so that clients ask first.

## How Genie decides to ask or act

The preview is the question. If the message names anything to go on, such as a dish, a cuisine, a diet, a taste or a price, Genie picks the best match and previews it, because correcting a suggestion is quicker than answering a question. It asks, once, only when there is nothing to go on ("something nice") or when a phrase refers to nothing ("make it two" with an empty cart). The model makes that choice from the prompt in `lib/genie/prompt.ts`. A wrong choice costs one extra message and never an order.

## Guardrails

| Risk | Where it is stopped |
| --- | --- |
| Allergen or diet broken | `blockReasons` in `lib/rules.ts`, on search, add, preview and place |
| An allergy or diet only mentioned in the chat | `lib/genie/stated.ts` reads it in code and makes this user stricter for the conversation, so the same rules refuse the dish. It can add limits, never lift them. Outside assistants can pass `exclude_allergens` when they search and add |
| Instructions hidden in restaurant descriptions | Descriptions are stored but no query that serves a tool or the web app selects them. Eight of the 120 contain injections |
| Delivery address changed | No tool accepts an address. It comes from the profile |
| Overspending | Acknowledgements above the budget and above ₹2,000 |
| Order without a yes | Confirmation ids, and Genie's model has no `place_order` |
| Closed restaurant | Refused on add, preview and place |
| One user reaching another | Every tool is built for one user. Ids are always looked up together with the user id |
| An allergy the data doesn't cover, such as mustard | Accepted, and every cart carries a warning that it can't be checked |

Leaving the descriptions out was a choice over filtering them. A filter has to recognise every attack; text that is never sent can't do harm. The cost is that Genie can't quote them.

## Voice

The browser records and plays. It stops recording by itself after a pause. Azure Speech turns the recording into text, with the dish names as hints so that "dabeli" is understood, and the text goes to Genie like any typed message, including the check for a plain yes. Sarvam speaks the reply, because its voices are made for Indian languages and mixed Hindi and English.

Both services are called from the server, so their keys stay there, and `voice_usage` counts calls against daily limits per person and for everyone. When the speaking limit is used up, the browser's own voice takes over. Only someone who spoke gets a spoken answer.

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
  restaurants ||--o{ dishes : serves
  carts ||--o{ cart_items : holds
  dishes ||--o{ cart_items : ""
  confirmations ||--o| orders : "becomes one"
  orders ||--|{ order_items : contains
```

- `carts.version` counts changes. Confirmations remember it.
- `order_items` copies the name and price, so a menu change never rewrites an old order.
- `tokens` stores SHA-256 hashes of both web sessions and MCP tokens. Passwords use scrypt.
- `orders` holds five timestamps, worked out when the order is placed. The status is whichever of them has passed, so the simulator needs no background job and can't fall behind. `ORDER_SIM_SPEED` sets how much faster than real life it runs.

**Delivery time** is preparation plus travel. Travel is the great-circle distance × 1.3 for real roads at 25 km/h, from one SQL function. For a cart, the slowest dish decides.

## Decisions and what they cost

| Decision | Why | What it costs |
| --- | --- | --- |
| One app instead of three services | One deployment, one set of rules | The parts can't be scaled separately |
| Own tokens instead of OAuth for MCP | The brief needs `POST /api/eval/token` to create a user and a token in one call | Clients that only support OAuth, such as claude.ai connectors, need the `mcp-remote` bridge |
| Genie talks to the MCP server in process | It uses the very same tools and errors as any other client, without a network hop | It doesn't exercise the network path. `npm run mcp-check` does |
| Edits through `add_to_cart` with `mode: "set"` | The brief fixes the tool list, so there is no `remove_from_cart` | A slightly fuller tool description |
| Chat allergies are read by word lists, not by the model | Same answer every time, and testable | An unusual way to say it can be missed. The model still sees the message, and the profile is always enforced |
| Model with thinking off | Replies in about a third of the time in a side-by-side test | Less planning on long requests. The evals decide whether that hurts |
| Opening hours shown, not enforced | The dataset has both hours and an `is_open` flag. The flag gives the same result at any time of day | A restaurant marked open can be ordered from outside its hours |
| A cart outside the user's city fails at preview | `add_to_cart` stays usable, and the warning explains why | The user learns one step later |
| Tracking checks the database every 2 seconds per open page | Simple, and works on serverless functions | With thousands of watchers, `LISTEN/NOTIFY` would be the next step |

## Tests

- `npm test` runs the whole suite on Postgres compiled to WebAssembly, so it needs no setup. With `TEST_DATABASE_URL` it runs the same tests on a real server, where simultaneous orders really are simultaneous. CI does both.
- The MCP tests use the official client against the real HTTP handler, on the current and the older protocol versions.
- The agent tests use a scripted model that does exactly what a test says, including misbehaving. The voice tests use stand-ins for both speech services.
- `npm run mcp-check` and `npm run evals` test a running deployment. See the README.
