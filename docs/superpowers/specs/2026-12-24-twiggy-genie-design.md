# Twiggy Genie: design

India AI Open, Round 2, AI Engineer (Build). Written 24 Dec 2026, before any app code.

## Intent

A user says "order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian" in any
MCP client, or in Twiggy's own chat, and gets the right food, safely, every time. "Safely" is the hard part:
the caller is a language model that can be wrong, over-eager, or talked into things by text it reads.

**One rule drives the design: the model may suggest, only code may decide.**

## Goals

- Everything in the brief: M1 to M6, G1 to G3, and all four bonus features.
- Every guardrail holds when a hostile or confused client calls the MCP server directly, with no Genie prompt.
- Someone who opens the live link in an incognito window can order food within a minute.
- A person can read the whole codebase in an evening and explain every file.

## Non-goals

- Real payments, delivery fees, taxes, coupons. An order's total is the sum of its items.
- OAuth sign-in for MCP clients. The brief specifies one bearer token per user.
- One order across several restaurants. A cart belongs to one restaurant, as in real food apps.

## Constraints

- The only model is `deepseek-v4.1-flash:cloud` through Ollama. It is a constant, not a setting. No fallback model.
- Exact contract: `POST /api/eval/token`, `/mcp`, and the eight tool names. Exactly eight tools, no extras.
- Dataset ids stay unchanged.
- Pauses to protect the model quota live only in the eval script, never in the app.
- No secrets in the repo or its history.

## Approaches considered

1. **One Next.js app; the MCP server and Genie share one set of domain functions (chosen).** One deployment, one
   place for each rule. Genie talks to the MCP server through a real MCP client, in process.
2. **Three services (API, MCP, web).** Mirrors the brief's diagram, but adds network hops, three deployments and
   service-to-service auth, and buys nothing at this size.
3. **Python FastAPI backend with a separate React app.** Fine tools, but two languages, two deployments and
   duplicated types.

## Architecture

```
 Claude / Cursor / Inspector ── bearer ──► /mcp ─┐
                                                 ├─► MCP server (8 tools) ─► domain (lib/) ─► Postgres
 Browser ─► /api/chat ─► Genie agent ─ MCP client┘                             ▲
 Browser ─► /api/* (cart, orders, profile, group) ─────────────────────────────┘
```

- **Domain (`lib/`)**: plain functions that take a `Db` first. All rules live here.
- **MCP (`lib/mcp.ts`, `app/mcp`)**: thin typed wrappers around the domain functions.
- **Genie (`lib/genie/`)**: AI SDK loop over the MCP tools, plus a deterministic confirmation step.
- **REST (`app/api/`)**: the same functions for the web UI, so the cart panel works even if the model is down.

## Key decisions

**Guardrails**
- `add_to_cart` refuses a dish that has one of the user's allergens, breaks their diet, or is from a closed
  restaurant. `preview_order` and `place_order` check again, because a profile or a restaurant can change.
- Diet rules: veg = `veg`; eggetarian = `veg` or `egg`; jain = `jain_friendly`; nonveg = anything.
- Search takes extra filters that can only narrow what the profile allows, never widen it.
- Allergens the dataset doesn't track (for example sesame) are stored and reported as "cannot verify", never
  silently ignored.
- Restaurant descriptions never leave the database. Eight contain injections. Filtering text is a guessing game;
  the field says nothing that `cuisine` and `city` don't, so no tool or API returns it.
- The delivery address comes only from the profile. No tool accepts an address.

**Confirmation**
- `preview_order` stores a snapshot and returns a random id that expires after 10 minutes, works once, belongs
  to one user, and is tied to the cart's version number. Any cart or profile change makes it invalid.
- `place_order` runs in one transaction with row locks, so two simultaneous calls create one order.
- Totals above ₹2,000 (`high_value`) or above the user's budget (`over_budget`) also need an explicit
  `acknowledge` entry. Without it `place_order` refuses and says to ask the user again.
- In Genie the model never receives `place_order`. When the last thing shown was a valid preview and the user's
  whole message is a plain yes, server code places the order. Above ₹2,000 it asks a second time first.

**ETA**: `prep_minutes + ceil(haversine_km × 1.3 / 25 km/h × 60)`. For a cart, the slowest dish plus travel. The
formula exists once, as a SQL function. A user's location is their city centre unless they share a position.

**Order simulator**: the timeline is computed when the order is placed and stored as timestamps; status is read
from the clock. No background worker to crash. Simulated time runs 15 times faster, so a 35-minute delivery takes
about 2 minutes 20 seconds. Orders can be cancelled until OUT_FOR_DELIVERY.

**Auth**: email and password with scrypt; opaque random tokens stored only as SHA-256 hashes, in one table for
web sessions and MCP tokens. The eval endpoint has to mint users and tokens from code, so this table must exist
whatever handles login; a second identity system would be extra surface.

**Ask or act**: act when the message, cart or history names anything concrete (dish, cuisine, taste, diet, price,
restaurant, "my usual"). Ask exactly one question when nothing does ("something nice"), or when it refers to
something that isn't there ("make it two" with an empty cart).

**Bonus**: browser speech APIs for voice; Hinglish in the prompt and in the yes/no matcher; group carts by
expiring link, where the host's allergies and diet apply to everything and only the host can order; suggestions
from the time in India and live weather.

## Left to the builder

Visual design, wording, file-level structure, and test layout.
