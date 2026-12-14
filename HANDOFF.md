# Handoff: Cricmawa IPL tracker, getting ready for auction day

Last updated: 2026-12-11. Read this before touching the code.

**Status:** PR #6 is merged. The Firebase live auction, chat and sold/unsold share cards are built on branch `feat/auction-2027-live`. What's left is mostly Firebase setup and rehearsal: **read [`FIREBASE.md`](FIREBASE.md)**, which has the setup steps, env vars, cost levers, checklists and troubleshooting.

## 1. What this project is

- **Site:** "Cricmawa IPL Live". It shows IPL 2027 retentions and releases (done), the 2026 results, and soon the **IPL 2027 auction live on 16 Dec 2026**.
- **Stack:** Next.js 15.5.29 (App Router) on **Vercel Hobby (free)**, Supabase (Postgres, Realtime, Storage), and Clerk for admin login (with a password fallback).
- **Money:** there are no ads and no revenue, so **every decision optimises for minimal cost**.
- **Expected auction-day load:**
  - 300–500 people on the site at once. The YouTube stream may have about 50k viewers, but most of them won't open the site.
  - 228 players under the hammer. Roughly 60 sold × 30–40 bids, plus about 60 unsold, comes to **about 2–4.5k live updates** over the day.
- **Latency:** the YouTube stream runs 5–15 s behind live, so sub-second updates on the site are plenty.

## 2. What went wrong, and what is already fixed

Vercel Hobby includes **4 Active CPU-hours a month**, and we used all of it. Vercel can **pause** a Hobby team that goes over its limits. A paused team waits about 30 days and **does not resume on its own**. If that happened on auction day, the site would be down.

Causes and fixes (PR **#6**, branch `fix/vercel-cpu-usage`; **open, not merged**: https://github.com/Rishikesh183/auction-tracker/pull/6):

| Cause | Fix |
|---|---|
| `middleware.ts` (Clerk) matched `/api/(.*)`. **On Vercel, middleware runs BEFORE the CDN cache**, so every viewer poll of `/api/squads` (every 8–11 s) and `/api/live-stream` (every 20 s) started a function, even on cache hits. | Matcher is now `'/api/((?!squads\|live-stream).*)'`. The admin POST for the live link moved to `/api/admin/live-stream`, so it still goes through Clerk. |
| `revalidateTag(SQUADS_TAG)` ran on every admin retention click, re-rendering `/retention`, 10 team pages, `llms.txt` and the share images each time. | Removed. Server HTML refreshes on a timer only. |
| Pages rebuilt every 30 s. Each rebuild costs Vercel **ISR writes** (the full player list is in the page payload). We are at **175k of 200k** ISR writes. | **Frozen:** `/retention`, `/retention/[team]`, `llms.txt`, `sitemap.xml` and the share images now rebuild once a day (`revalidate = 86400`; `FROZEN_S` in `lib/squadsServer.ts`). A redeploy refreshes everything. |
| `/api/squads` used `s-maxage=3`, and the browser fetched with `cache: 'no-store'`. | `CDN-Cache-Control: max-age=30` (shared by everyone at the CDN) and `Cache-Control: max-age=0, must-revalidate` (browsers always ask again). Browsers now use the default fetch mode. |
| The share images (`opengraph-image.tsx`) run on the edge runtime, so they are re-rendered on every request; drawing a PNG is CPU-heavy. | A separate snapshot cache plus a 1-day CDN cache header in `lib/ogImage.tsx`. |

Verified: `tsc --noEmit` is clean, and `next build` passes on 15.5.29. Retention routes show `1d` revalidate in the build output.

**After merging:** check Vercel → Observability → Functions, sorted by CPU, and confirm that middleware and `/api/squads` have dropped down the list. Also check the Usage page for the date your limits reset.

## 3. Decisions made (and why)

1. **Stay on this Vercel account.** Do not create a second one to get around the limits. Vercel's fair-use guidelines say "Circumventing ... Vercel's limits ... is a violation", and both accounts could be banned. Cut usage instead.
2. **Use Firebase Realtime Database (RTDB), on the Blaze pay-as-you-go plan, for the live auction and a chat.** Do not use Supabase Pro for this.
   - Supabase Free can't handle it: it allows **200** concurrent realtime connections and **100 messages/s**. One bid sent to 500 viewers is 500 messages in that second, which is what broke realtime on retention night. See the comment in `lib/useSquads.ts`.
   - Supabase Pro is a flat $25/month whether 100 or 500 people show up. The owner rejected it as wasteful.
   - Firebase RTDB on Blaze allows 200k connections and bills about **$1/GB downloaded**. The Spark (free) plan includes about 10 GB a month. We could not confirm whether that free amount carries over to Blaze; assume it might not.
   - **Do not use Firestore.** It bills per document read, so every chat message to every listener counts as a read, and its live updates are slower.
   - RTDB is about as fast as Supabase Broadcast (a few hundred ms) **if the database is in `asia-southeast1` (Singapore)**. The default region is in the US and adds about 200 ms. **You cannot change the region later.**
3. **Migrate slowly.** Supabase stays the source of truth for existing data (squads, retention, trades, 2026 tables). Firebase is used only for the auction-day live state and the chat. Move more over later if needed.
4. **Player photos stay in `public/players/`** (no R2, no database). There are only 24 files today, about 85 KB each. 400 photos as WebP at roughly 20–30 KB is about 10 MB in total. Even 500 users × 100 photos is well inside Vercel's 100 GB and 1M requests. Photos uploaded on the day can keep using the existing Supabase Storage upload (`lib/storage.ts`, `app/api/player/upload-photo`).
5. **No polling of Vercel during the auction.** 500 users polling every 3 s for 8 h is about 5M requests; Hobby includes 1M CDN requests a month. Live data must come from Firebase over a socket.

## 4. Cost estimate for auction day (Firebase RTDB)

| What | 500 users | 100 users |
|---|---|---|
| Live updates: 4.5k × users × 0.5–1 KB | 1.1–2.3 GB | 0.2–0.5 GB |
| Join and reconnect (state + last 200 chat messages, about 3× per user) | about 0.2 GB | about 0.05 GB |
| Chat: about 5k messages × users × 0.3 KB | about 0.75 GB | about 0.15 GB |
| **Total** | **about 2–3.5 GB, $0–4** | **about 0.5–0.7 GB, about $0** |

If the chat is busy (about 20k messages), add about 3 GB at 500 users.

**Blaze has no hard spending cap.** Budget alerts only send email. A runaway write loop or a chat spammer gets sent to every viewer, so the security rules and rate limits are the real cost control.

## 5. To-do list, in order

- [x] **Merge PR #6**. Still to do: confirm CPU and ISR usage flatten (Observability + Usage).
- [ ] Check when Vercel's usage period resets. Make sure ISR writes stay under 200k until then. The retention pages are frozen now, so writes should nearly stop.
- [ ] Create the Firebase project and the RTDB in **asia-southeast1**. Switch to Blaze (needs a card). Set a **budget alert**, for example ₹200 / $3, and actually watch it on the day.
- [x] Design the RTDB data shape (`lib/auction.ts`; money stored in **lakhs as integers**). Keep live payloads tiny. Suggestion:
  - `live/current`: `{ playerId, name, team?, base, bid, biddingTeam, status, updatedAt }`. One small object, overwritten per bid.
  - `live/results/{playerId}`: `{ status: sold|unsold, team, price, at }`, so latecomers get the sold list.
  - `chat/{pushId}`: `{ uid, name, text (<= 200 chars), at }`. Clients read with `limitToLast(200)`. Prune old messages, or just let `limitToLast` cap reads.
- [x] **Security rules:** `database.rules.json` (36 emulator tests pass, see section 8).
  - Only admins write `live/*`. Use Firebase Auth custom claims, or write from a Next API route with the Admin SDK, behind the existing `withAdmin`.
  - Chat writes need auth (anonymous auth is fine).
  - Validate length and type.
  - Rate-limit per user, for example a `lastMessageAt/{uid}` rule allowing ≥ 3 s between messages.
  - Nobody can write elsewhere.
- [x] **Admin bid flow** (`/admin/auction-2027`; admin browser writes RTDB directly with a custom token, no Vercel call per bid): the admin presses a bid button, which writes `live/current` (and Supabase, if we still want history there). Viewers listen to `live/current` and `live/results` only.
- [x] **Build the auction page** (static, `○` in build output): `app/auction-2027/page.tsx` is currently a countdown placeholder. Make it a static client page. It must not render on the server per request, and it needs no ISR.
- [x] **Chat UI** (`components/auction/ChatPanel.tsx`; newest 200 messages; the admin console deletes older ones every 60 s, see `pruneChat`): the last 200 messages, a name prompt, and a send box that is disabled during the cooldown.
- [ ] Convert player and auction photos to WebP and add them to `public/players/<TEAM>/`. `scripts/photo-manifest.mjs` regenerates `lib/player-photos.json` on build.
- [ ] **Load test** before the 16th (`scripts/load-test-rtdb.mjs`, ready): open many tabs or a script with about 100 RTDB listeners, fire bids, and watch the latency and the Firebase usage graph.
- [x] Slowed polling: `/api/squads` 8 s → 60 s, header `/api/live-stream` 30 s → 60 s and off on `/auction-2027`. Was: turn off or slow `/api/squads` polling on pages that don't need live data during the auction (`lib/useSquads.ts`, `VIEWER_POLL_MS`).

## 6. Things that will bite you

- **Middleware runs before the CDN cache on Vercel.** Never add public, high-traffic routes to the `middleware.ts` matcher.
- **`dynamicParams = false` combined with `revalidateTag`** made every `/retention/[team]` page return 404 in Next 15. See the comment in that page.
- **`opengraph-image.tsx` files use `runtime = 'edge'`.** Edge routes are always dynamic, so a `revalidate` export does nothing there; caching comes only from the `Cache-Control` header in `lib/ogImage.tsx`.
- **Local `node_modules` once held Next 14 while the lockfile said 15.5.29.** Run `npm ci` if `node -p "require('next/package.json').version"` doesn't print 15.5.29.
- **Test builds:** `NEXT_DIST_DIR=.next-cpucheck npx next build` keeps the build out of `.next`, but it appends to `tsconfig.json`. Run `git checkout tsconfig.json` afterwards, and delete the folder.
- **The 2026 auction code (`app/live`, `app/admin`, `lib/realtime.ts`)** uses Supabase `postgres_changes` on the `current_player`, `bidding_history` and `teams` tables. That pattern does not scale; do not reuse it for 2027.
- **`lib/useSquads.ts`:** viewers poll the CDN; admin pages (`fresh: true`) use Supabase realtime directly.
- Windows machine: use Git Bash for scripts. Paths contain `[team]`, so quote them.

## 7. Key files

| File | Role |
|---|---|
| `middleware.ts` | Clerk on `/admin` and the non-public `/api` routes |
| `lib/adminAuth.ts` | `withAdmin` / `requireAdmin` (Clerk, or the signed password cookie) |
| `app/api/squads/route.ts` | Public snapshot JSON: CDN-cached, in-memory cache, request coalescing |
| `lib/useSquads.ts` | Client hook: viewers poll `/api/squads`; admin uses realtime |
| `lib/squadsServer.ts` | Server snapshot (`unstable_cache`, frozen to 1 day) |
| `app/api/retention/route.ts` | Admin writes for retention and trades |
| `app/api/live-stream/route.ts`, `app/api/admin/live-stream/route.ts` | "Watch live" link: public GET / admin POST |
| `app/auction-2027/page.tsx` | Auction page placeholder: **next build target** |
| `supabase/*.sql` | Schema and migrations (run manually in the Supabase SQL editor) |

## 8. Live auction: how it's built and what to do next

Full operating guide: **[`FIREBASE.md`](FIREBASE.md)**. Summary below.

**Share cards:** after Sold/Unsold the console renders 16:9 (1920×1080), 1:1 (1080×1080) and 9:16 (1080×1920) PNGs on a canvas in the admin browser (`lib/resultCard.ts`), with a Cricmawa watermark at the bottom. Download, copy or share them; the 🖼 button on any result row regenerates them. There is no server cost.

### Files

| File | Role |
|---|---|
| `lib/auction.ts` | RTDB data shape, money helpers (lakhs), IPL bid increments |
| `lib/firebase.ts` | Lazy Firebase client (`getDb`, `getFirebaseAuth`) |
| `lib/useAuction.ts` | Viewer hook: one `onValue('live')` socket; hidden tabs go offline after 2 min |
| `lib/useChat.ts` | Chat: `limitToLast(200)`, subscribed only while the panel is open; anonymous auth only on first send |
| `lib/auctionAdmin.ts` | Admin writes: bring player, bid, sold (atomic purse `increment`), unsold, revert, seed teams, moderation |
| `lib/firebaseToken.ts`, `app/api/admin/firebase-token` | Mints a custom token `{ admin: true }` (RS256 via node:crypto, no firebase-admin). Refuses while the default demo passwords are active |
| `lib/auctionPool.ts` | **Fill in the official auction list** (name, role, overseas, base in lakhs, set) |
| `app/admin/auction-2027/page.tsx` | Auction console: team bid buttons with next increment, custom bid, undo (Ctrl+Z), sold/unsold, results revert, show state/banner/stream/chat toggle, seed purses from retention, chat delete/mute, reset after tests |
| `components/auction/*` | Viewer UI: current player, purses, sold/unsold list, chat |
| `database.rules.json`, `firebase.json`, `tests/database.rules.test.mjs` | Rules: `npm run test:rules`, then `npm run deploy:rules` |
| `scripts/load-test-rtdb.mjs` | `npm run loadtest -- 100` |
| `lib/resultCard.ts`, `components/auction/ResultCardPanel.tsx` | Sold/unsold share cards |

### Setup (owner)

1. Firebase console → new project → Realtime Database → **location Singapore (asia-southeast1)** → start in locked mode.
2. Authentication → Sign-in method → enable **Anonymous** (chat). Custom tokens need nothing extra.
3. Upgrade to Blaze, set a budget alert.
4. Deploy rules: `npx firebase-tools login`, then `npx firebase-tools deploy --only database --project <id>` (or paste `database.rules.json` into the console's Rules tab).
5. Project settings → add a Web app → copy config. Service accounts → Generate new private key.
6. Env vars (Vercel + `.env.local`):
   ```
   NEXT_PUBLIC_FIREBASE_API_KEY=
   NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=<id>.firebaseapp.com
   NEXT_PUBLIC_FIREBASE_DATABASE_URL=https://<id>-default-rtdb.asia-southeast1.firebasedatabase.app
   NEXT_PUBLIC_FIREBASE_PROJECT_ID=<id>
   NEXT_PUBLIC_FIREBASE_APP_ID=
   FIREBASE_CLIENT_EMAIL=firebase-adminsdk-...@<id>.iam.gserviceaccount.com
   FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
   ```
   Without the `NEXT_PUBLIC_FIREBASE_*` vars, `/auction-2027` shows the old countdown page.
7. Make sure Clerk keys (or `ADMIN_USERNAME`/`ADMIN_PASSWORD`) are set: the token route refuses the built-in demo logins.

### Auction-day flow

1. Console → **Seed from retention** (purse = `season_teams.purse`, squad/overseas = retained players). Check the numbers.
2. Set stream link, banner, open chat, state **Live**.
3. Per player: **Bring to auction** → click the bidding team each raise → **Sold** / **Unsold**. Mistakes: Undo bid (Ctrl+Z), or the ↺ on a result (gives money back).
4. After test runs: **Reset results**, **Clear chat**, re-seed teams.

### Not done yet

- Sold players are only in Firebase. If the squads/team pages should show auction buys, add an admin "sync to Supabase" step (insert `squad_players` with `acquired_via: 'auction'`, update `season_teams.purse`) after the auction. Mind ISR writes when you do.
- Photos for auction players: put `<name-slug>.webp` in `public/players/AUCTION/`; `photoKeyForName` finds them by name.
- One operator at a time: bids are absolute writes, two consoles bidding at once would overwrite each other.
