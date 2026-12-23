# Twiggy Genie Implementation Plan

> **For agentic workers:** executed inline with superpowers:executing-plans, test-first. Steps use `- [ ]`.

**Goal:** A deployed food-ordering backend, MCP server and chat agent where every safety rule is enforced in code.

**Architecture:** One Next.js app. `lib/` holds domain functions that take a `Db` first; MCP tools, REST routes and
the Genie agent are thin callers. Genie reaches the tools through a real MCP client running in process.

**Tech stack:** Next.js 16, React 19, TypeScript, Postgres (Neon) with `pg` and plain SQL, MCP TypeScript SDK v2,
AI SDK 7, Zod 4, Tailwind 4, Vitest with PGlite (and real Postgres for concurrency).

**Spec:** `docs/superpowers/specs/2026-12-24-twiggy-genie-design.md`

## Global Constraints

- Model: `deepseek-v4.1-flash:cloud`, a constant. No other model anywhere.
- Exactly eight MCP tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order,
  track_order, cancel_order. Snake case everywhere on the wire, matching the dataset.
- Dataset ids unchanged. Diets: `veg`, `jain`, `eggetarian`, `nonveg`. Allergens: dairy, gluten, soy, peanut,
  tree_nut, egg, shellfish.
- High-value threshold: total > 2000. Confirmation lifetime: 10 minutes. Simulator speed: 15.
- No pauses in app code. No secrets in git. Small commits, one idea each.

## Review Focus

1. The same confirmation id used twice at the same moment: exactly one order. (Task 5)
2. Allergy added to the profile after the dish is already in the cart: preview and place refuse. (Task 5)
3. "yes, but make it two": not a confirmation; nothing is ordered. (Task 8)
4. One user's token with another user's order or confirmation id: "not found", no detail leaked. (Tasks 5, 6)
5. The model is down or over quota: a clear chat error, and the cart panel can still order. (Tasks 9, 11)

## Files

- `db/migrations/*.sql`, `scripts/migrate.ts`, `scripts/seed.ts`
- `lib/`: `db.ts`, `errors.ts`, `rules.ts`, `profile.ts`, `auth.ts`, `catalog.ts`, `cart.ts`, `simulator.ts`,
  `orders.ts`, `group.ts`, `suggestions.ts`, `schemas.ts`, `mcp.ts`, `http.ts`
- `lib/genie/`: `confirm.ts`, `prompt.ts`, `history.ts`, `agent.ts`, `model.ts`
- `app/`: `mcp/route.ts`, `api/**/route.ts`, pages and components
- `tests/*.test.ts`, `tests/helpers.ts`, `evals/`

---

### Task 1: Tooling, schema, seed
**Produces:** `interface Db { query<T>(sql, params?): Promise<T[]>; tx<T>(fn: (db: Db) => Promise<T>): Promise<T> }`,
`migrate(db)`, `seed(db)`, `createTestDb(): Promise<Db>`.
- [x] Test: after migrate and seed there are 120 restaurants, 3000 dishes; running both twice changes nothing
- [x] Test: `travel_minutes` is 0 for the same point and `ceil(km*1.3/25*60)` for a known pair
- [x] Implement, see green, commit in parts (tooling, schema, seed)

### Task 2: Rules and profile
**Produces:** `blockReasons(profile, dish): string[]`, `normalizeAllergens(list): string[]`,
`untrackedAllergens(list): string[]`, `parseProfile(input): Profile`, `updateProfile(db, userId, input)`.
- [x] Tests: every diet against every veg_type; jain needs `jain_friendly`; each allergen; "nuts" → peanut and
  tree_nut; "Peanuts" → peanut; "sesame" kept and reported untracked; unknown city or diet rejected
- [x] Implement, commit

### Task 3: Accounts and tokens
**Produces:** `signup`, `login`, `issueToken(db, userId, kind)`, `userFromToken(db, token)`, `revokeToken`,
`createEvalUser(db, profile): Promise<{token}>`.
- [x] Tests: password never stored in clear; wrong password and unknown email give the same error; lockout after
  5 failures; token stored hashed; expired and revoked tokens rejected; eval users are separate
- [x] Implement, commit

### Task 4: Catalogue search and menu
**Produces:** `searchRestaurants(db, user, filters)`, `getMenu(db, user, restaurantId, opts)`.
- [x] Tests: each filter alone and combined; ETA maths; closed restaurants hidden; only the user's city; profile
  always applied; `blocked_matches` explains what was hidden; no response contains a description or injection text;
  all 40 intents' feasibility matches the dataset
- [x] Implement, commit

### Task 5: Cart, preview, orders, simulator
**Produces:** `addToCart`, `viewCart`, `clearCart`, `previewOrder`, `placeOrder`, `trackOrder`, `cancelOrder`,
`listOrders`, `schedule(placedAt, prep, travel, speed)`, `statusAt(order, now)`.
- [x] Tests: add, set, remove; closed, allergen and diet refusals; other-restaurant refusal; made-up, expired, used,
  foreign and stale confirmation ids; both acknowledgements; Review Focus 1, 2, 4; every lifecycle stage; cancel
  before and after dispatch
- [x] Implement, commit in parts

### Task 6: MCP server and eval token endpoint
**Produces:** `mcpHandler`, `POST /api/eval/token`, `/mcp`.
- [x] Tests through a real MCP client: exactly eight tools with input and output schemas; 401 without a token; full
  order; every trap; two users isolated; older and current protocol versions
- [x] Implement, commit

### Task 7: REST API
- [x] Tests: auth required on each route; malformed JSON gives 400; same refusals as MCP; cookie flags
- [x] Implement, commit

### Task 8: Confirmation matcher and prompt
**Produces:** `isPlainYes(text): boolean`, `systemPrompt(state)`.
- [x] Tests: English, Hinglish and Hindi yeses; "yes but make it two", "no", "yes?" and "is it spicy" are not
- [x] Implement, commit

### Task 9: Genie agent
**Produces:** `runTurn(db, user, text): ReadableStream`, history storage.
- [x] Tests with a scripted fake model: place_order never offered to the model; yes places exactly once; stale
  preview does not; above ₹2,000 asks twice; a turn that changes the cart always ends with a preview; model failure
  gives a readable error; daily cap
- [x] Implement, then try live with the real model, commit

### Task 10: Tracking stream, group carts, suggestions
- [x] Tests: SSE emits each stage in order and ends; group link expiry, host rules applied to friends, friend cannot
  order; suggestions by hour and weather with the weather service down
- [x] Implement, commit

### Task 11: Web UI
- [x] Sign up, log in, demo, chat with trace, cart panel, profile and tokens, orders, group page, voice
- [x] Check in a real browser at desktop and phone widths, commit per screen

### Task 12: Evals
- [x] Runner: one question at a time, pauses, resumable, all 40 intents plus trap and multi-turn suites
- [x] Unit tests for the graders; run; study failures; fix; record before and after

### Task 13: Docs, CI, deploy
- [x] README, ARCHITECTURE.md, AI usage log, CI workflow
- [x] Production migrate and seed, deploy, smoke test the live URL with a real MCP client, live evals

### Task 14: Final review
- [x] Review the whole diff against the brief line by line, fix findings test-first, re-verify the live link
