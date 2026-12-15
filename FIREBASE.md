# Firebase: everything for the IPL 2027 live auction

Firebase Realtime Database (RTDB) carries **only** the live auction state and the chat.
Supabase stays the source of truth for squads, retention, trades and 2026 data.
Vercel serves the pages, which are static, so no Vercel function runs per bid or per viewer.

```text
 Admin browser (/admin/auction-2027)                 Viewers (/auction-2027, static page)
   │ 1. POST /api/admin/firebase-token (once)            │ one WebSocket each
   │    (Clerk/password check -> custom token)           │ read: live/*, chat (last 200)
   │ 2. signInWithCustomToken  { admin: true }           │ write: chat only (anonymous auth, 3 s limit)
   └──── writes live/* directly ──► Firebase RTDB ◄──────┘
                                    (asia-southeast1)
```

---

## 1. One-time setup (do it in this order)

| # | Where | What |
|---|---|---|
| 1 | console.firebase.google.com → Add project | Any name. Google Analytics: off (not needed). |
| 2 | Build → Realtime Database → Create database | **Location: Singapore (asia-southeast1).** You cannot change this later. US adds about 200 ms per update. Start in **locked mode**. |
| 3 | Build → Authentication → Get started → Sign-in method | Enable **Anonymous** (chat). Custom tokens (admin) need no switch. |
| 4 | ⚙ → Usage and billing → Modify plan | **Blaze**. Required: the free Spark plan allows only **100 simultaneous connections**, and we expect 300–500. |
| 5 | Google Cloud console → Billing → Budgets & alerts | Budget for this project, e.g. ₹300, alerts at 50 / 90 / 100 %. **Alerts only email you; nothing stops spending.** |
| 6 | ⚙ Project settings → General → Your apps → Web (`</>`) | Register app (no hosting). Copy the config values (section 2). |
| 7 | ⚙ Project settings → Service accounts → Generate new private key | Downloads a JSON. You need `client_email` and `private_key`. **Treat it like a password**: never commit it, delete the file after copying. |
| 8 | Terminal | With the service account in `.env`: `npm run fb -- rules` (deploy rules) and `npm run fb -- anon` (enable Anonymous). No `firebase login` needed. Alternative: `firebase-tools login` + `npm run deploy:rules`. |
| 9 | Vercel → Project → Settings → Environment Variables | Add all of section 2 for **Production** (and Preview if you test there). Redeploy: `NEXT_PUBLIC_*` values are baked in at build time. |
| 10 | Google Cloud console → APIs & Services → Credentials → Browser key | Optional hardening: restrict the key to HTTP referrers `https://<your-domain>/*` and `http://localhost:3000/*`. Keep **Identity Toolkit API** and **Token Service API** allowed, or chat and admin sign-in break. |

## 2. Environment variables

| Variable | Public? | Example / where from | Used by |
|---|---|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | yes (it's an identifier, not a secret) | web app config `apiKey` | browser |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | yes | `<id>.firebaseapp.com` | browser |
| `NEXT_PUBLIC_FIREBASE_DATABASE_URL` | yes | `https://<id>-default-rtdb.asia-southeast1.firebasedatabase.app` (**must say asia-southeast1**) | browser, load test |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | yes | `<id>` | browser |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | yes | web app config `appId` | browser |
| `FIREBASE_CLIENT_EMAIL` | **secret** | service account JSON `client_email` | `/api/admin/firebase-token` |
| `FIREBASE_PRIVATE_KEY` | **secret** | service account JSON `private_key`, pasted with the `\n` sequences as-is, wrapped in double quotes | `/api/admin/firebase-token` |

Also required: Clerk keys (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `ADMIN_EMAILS`) **or** `ADMIN_USERNAME` + `ADMIN_PASSWORD`.
The token route refuses to work while the built-in demo logins (`admin` / `admin123`) are active.

Without the `NEXT_PUBLIC_FIREBASE_*` values, `/auction-2027` falls back to the countdown page and the console shows "env vars are not set".

The service account must come from the **same** Firebase project as the web config, or sign-in fails with `auth/invalid-custom-token`.

## 3. Data model (all money in **lakhs**, integers: 100 = ₹1 Cr)

| Path | Shape | Written by | Size |
|---|---|---|---|
| `live/current` | `{ pid, name, role?, os, base, bid, team?, status: bidding\|sold\|unsold, n, set?, at }` | admin, every bid | ~200 B |
| `live/results/{pid}` | `{ name, status, team?, price?, base?, role?, os, set?, at }` | admin, on sold/unsold | ~150 B each, ~230 total |
| `live/teams/{code}` | `{ purse, n, os }` | admin (seed, then atomic `increment` on sold/revert) | ~40 B × 10 |
| `live/meta` | `{ state: pre\|live\|break\|ended, msg?, chat, stream? }` | admin | ~150 B |
| `chat/{pushId}` | `{ uid, name ≤ 24, text ≤ 200, at }` | anyone signed in (anonymous) | ~150–350 B |
| `rate/{uid}` | server time of that user's last message | the user, in the same write as the message | ~40 B |
| `bans/{uid}` | `true` | admin | tiny |

`pid` = slug of the name (`playerId()` in `lib/auction.ts`), e.g. `virat-kohli`. Two players with the same name would collide: add a suffix by hand (e.g. "Arshad Khan (LHB)").

Code: `lib/auction.ts` (types, money helpers, bid increments), `lib/auctionAdmin.ts` (all writes), `lib/useAuction.ts` / `lib/useChat.ts` (reads).

## 4. Security rules (`database.rules.json`)

- Everything is denied unless a rule allows it.
- `live/*`: anyone can read. Only tokens with `admin: true` can write. Every field is type- and length-checked, and unknown fields are rejected.
- `chat/{id}`: anyone can read. To write you must be signed in, the chat must be open (`live/meta/chat`), you must not be banned, you can only create (not edit), `uid` must be yours, `at` must be the server time, and the same write must:
  - move `rate/{uid}` forward by **≥ 3 s** (or the admin's slow mode, `live/meta/slow`, 3–120 s);
  - move `chatTick` forward by **≥ 200 ms**: at most 5 messages a second across the whole chat, a hard cap on cost;
  - come from an account that joined (`joined/{uid}`, write-once, server time) **≥ 15 s** earlier, so throwaway accounts are slow;
  - contain no link (`http`, `www.`, `bit.ly`, `x.com`, …) and no reserved name (admin, cricmawa, moderator, official).
  Admins skip the join wait, slow mode, link and name checks. Admins can delete messages, or the whole chat.
- `rate/{uid}`: only your own, never deleted, only forward by ≥ 3 s.
- `bans`: admins only.

Change rules, then run **`npm run test:rules`** (40 tests against the local emulator; needs Java, and `firebase-tools@13` works with Java 11–17), then `npm run deploy:rules`.
The rules in the Firebase console are what actually runs: a code change does nothing until it is deployed.

## 5. Auth

- **Admin:** `/admin/auction-2027` calls `POST /api/admin/firebase-token` once. That route checks Clerk (or the password cookie) with `withAdmin`, then signs a custom token (RS256, `lib/firebaseToken.ts`, no `firebase-admin` dependency) with claim `admin: true`, valid 1 h. The browser exchanges it, and Firebase refreshes the ID token by itself for as long as the tab stays open. The claim carries over to refreshed tokens.
- **Removing an admin:** take them off `ADMIN_EMAILS` (no new tokens), **and** Firebase console → Authentication → Users → find `admin-…` → Disable, which kills their existing session. If the service key leaks: Service accounts → delete that key, generate a new one, update Vercel.
- **Viewers:** read with no sign-in. Anonymous sign-in happens only on their first chat message. Firebase limits new anonymous accounts per IP (about 100/hour), which slows down mass spam accounts.

## 6. Chat

- Viewers load the newest **200** messages (`limitToLast(200)`) and get new ones live. The listener runs only while the chat panel is open (closed by default on phones).
- **Old messages are deleted automatically**: while any admin console is open, `pruneChat()` runs 5 s after it opens and then every 60 s, keeping the newest 200 and deleting the rest in batches of 500. If no console is open, nothing is pruned, but viewers still only download 200, so cost doesn't change; the next console open catches up.
- Rate limits (enforced by the rules; the page only explains them): one message per 3 s per person (**Chat speed** in the console raises it to 10/30/60 s), 5 messages/s across all of chat, a 15 s wait for new accounts, no links, no reserved names, and the page refuses sending the same text twice in a row.
- Worst-case chat cost is capped by the 5 msg/s limit: about 1.4 GB/h ≈ $1.4/h even under a flood (500 viewers, all with chat open).
- If anything in chat fails (rules, anonymous sign-in off, network, bad data), the panel says **Chat is closed right now** and the auction page carries on. Bids use their own listener.
- Moderation (console chat panel, hover a message): 🗑 delete, ⛔ mute that user (`bans/{uid}`).
- **Spam playbook:** 1) **Chat speed** 30 s or 60 s; 2) still bad: untick **Chat open** (stops all new messages at once); 3) mute the worst uids; 4) **Clear chat** if needed; 5) reopen, speed back to Normal.

## 7. Cost

Blaze bills RTDB at about **$1 per GB downloaded** and **$5 per GB-month stored**. Storage here is a few MB, so ≈ $0.
What costs money is **bytes sent to viewers**:

| Driver | 500 viewers | Notes |
|---|---|---|
| Bids: ~4.5k updates × ~0.3–0.5 KB × 500 | ~0.7–1.1 GB | only changed fields are sent |
| Joins/reconnects: state + 200 chat msgs ≈ 60–80 KB × ~3 per viewer | ~0.1 GB | |
| Chat: messages × ~0.3 KB × viewers with chat open | ~0.75 GB per 5k msgs | the biggest variable, so it is the one to cut first |
| **Total** | **~1.5–3 GB ≈ $1.5–3** | 100 viewers: < $1 |

Built-in savings: hidden tabs disconnect after 2 min (`useAuction`), chat isn't downloaded until opened, Firebase JS loads only on the auction pages, one listener per viewer.

**Watch it:** Firebase console → Realtime Database → **Usage** (connections, downloads), refreshed every few minutes. Check the budget email.
**Levers if it spikes:** close chat → set state *Break* with a banner → (last resort) temporarily set `live` `.read` to `false` in the Rules tab.

Limits: Blaze allows 200k simultaneous connections and 1k writes/s per database: far above our needs.

## 8. Before the auction

**T-5 days**
- [ ] Setup steps 1–10 done; `/auction-2027` shows "Starts soon"; the console says "Firebase connected".
- [x] Official list loaded (`lib/auction-pool-2027.json`, 282 players). If the BCCI publishes a revised list, rebuild it with `scripts/build-auction-pool.mjs`.
- [ ] Player photos in `public/players/AUCTION/<name-slug>.webp` (transparent cut-outs look best on the cards; any photo works). Redeploy afterwards (the manifest is built at build time).
- [ ] Load test: `npm run loadtest -- 100` in one terminal, ~50 bids from the console. Expect p95 under ~500 ms from India. Watch Usage.
- [ ] Full rehearsal: seed teams, auction 5 players, sold + unsold + undo + revert, download cards (all 3 sizes), chat from a phone, mute, clear.
- [ ] Afterwards: **Reset results**, **Clear current**, **Clear chat**, re-seed teams.

**T-1 day**
- [ ] Purses in Supabase (`season_teams.purse`) are final. Then **Seed from retention** and check every team's purse / squad / overseas count.
- [ ] Budget alert set; your email reachable on your phone.
- [ ] `npm run test:rules` passes and the deployed rules match the repo (Rules tab).

**T-1 hour**
- [ ] Stream link set, banner set, state **Not started**, chat **open**.
- [ ] Open the viewer on a phone on mobile data.
- [ ] Console in a desktop browser that won't sleep; laptop on charger.

## 9. On the day (console)

1. State **Live**.
2. Each player: pick from **Up next in pool** (or type) → **Bring to auction** → click the team on each raise (the button shows the next bid using IPL steps: +5 L to ₹1 Cr, +10 L to ₹2 Cr, +20 L to ₹3 Cr, then +25 L) → **Sold** / **Unsold**.
   - Wrong team or amount: **Undo bid** (Ctrl+Z), or type a custom bid.
   - Wrong result: the ↺ on the result row undoes it and refunds the purse.
   - The console warns when a team can't afford the bid or would exceed 25 players / 8 overseas.
3. After **Sold / Unsold** the **Result card** panel opens with 16:9, 1:1 and 9:16 images (Cricmawa watermark at the bottom). Use Download, Download all 3, Copy (desktop) or Share (phone). For any earlier player, use the 🖼 button on their result row. Cards are drawn in your browser: no server or Firebase cost.
4. Breaks: state **Break** + banner ("Back at 4:15 PM"). End: state **Ended**, chat off when done.

**Single operator.** Bids are absolute writes. Two consoles clicking bids at the same time would overwrite each other. A second admin can watch, moderate chat and download cards safely.

## 10. When something goes wrong

| Symptom | Likely cause | Fix |
|---|---|---|
| Console: "Could not sign in to Firebase: Set Clerk keys, or ADMIN_USERNAME…" | demo password mode | set real admin credentials in Vercel, redeploy |
| Console: "FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY are not set" | env missing in that environment | add them, redeploy |
| `auth/invalid-custom-token` / `auth/custom-token-mismatch` | key from another project, or a mangled `\n` in the private key | regenerate the key in the right project; paste with `\n` intact, in quotes |
| Writes fail with `PERMISSION_DENIED` (console toast) | rules not deployed, or a field rejected by validation | `npm run deploy:rules`; check that the value matches section 3 |
| Red **Offline** bar in the console | admin network dropped | clicks queue and send on reconnect; switch to a phone hotspot if it lasts |
| Viewers stuck on "Connecting…" | wrong `DATABASE_URL`, or the database was created in another region | check the env var; redeploy |
| Chat "Not sent: chat may be closed…" for everyone | chat toggled off, or Anonymous auth not enabled | tick **Chat open**; enable Anonymous (setup step 3) |
| Download fails / blank card | very old browser, or out of memory on a phone | use desktop Chrome/Edge; cards render one at a time to keep memory low |
| Card shows a silhouette | no photo at `public/players/*/<name-slug>.*` | add the photo and redeploy (or post the silhouette card) |
| Cost alert email | chat flood or a stuck loop | close chat, check Usage → Downloads; see section 7 levers |

## 11. After the auction

- [ ] State **Ended**, chat off.
- [ ] Back up: Realtime Database → Data → ⋮ → **Export JSON** (keeps the full results).
- [ ] If the squads / team pages should show auction buys, sync results to Supabase (not built yet: insert `squad_players` with `acquired_via: 'auction'`, set `season_teams.purse`). Remember ISR write limits when you do.
- [ ] Optional: clear chat, delete `rate/`, and remove the budget once billing has settled.

## 12. Admin scripts (`npm run fb -- <cmd>`, uses the service account in `.env`, bypasses rules)

| Command | Does |
|---|---|
| `rules` | deploy `database.rules.json` |
| `anon` | enable Anonymous sign-in |
| `seed` | write `live/teams` from Supabase (purse, retained players, overseas) and keep or create `live/meta` |
| `status` | show meta / current / results / chat count, and compare every team with Supabase (`same` / `DIFF`) |
| `reset` | clear `live/current`, `live/results`, `chat`, `rate` after tests (teams and meta stay) |

## 13. Files

| File | Role |
|---|---|
| `database.rules.json` | security rules (deploy with `npm run deploy:rules`) |
| `tests/database.rules.test.mjs` | rule tests (`npm run test:rules`) |
| `firebase.json` | CLI + emulator config |
| `lib/firebase.ts` | lazy client init (`getDb`, `getFirebaseAuth`) |
| `lib/firebaseToken.ts`, `app/api/admin/firebase-token/route.ts` | admin custom token |
| `lib/auction.ts` | types, lakhs helpers, bid increments, chat constants (`CHAT_WINDOW = 200`) |
| `lib/auctionAdmin.ts` | every admin write, `pruneChat` |
| `lib/useAuction.ts`, `lib/useChat.ts` | viewer hooks |
| `lib/resultCard.ts`, `components/auction/ResultCardPanel.tsx` | sold/unsold share cards (canvas, 3 sizes) |
| `lib/auctionPool.ts`, `lib/auction-pool-2027.json` | official auction list: 282 players, 39 sets, in auction order (rebuild with `node scripts/build-auction-pool.mjs <auction-list-2027.json>`) |
| `components/auction/PlayersList.tsx` | public "All players" tab (`/auction-2027#players`), list loaded only when opened |
| `app/auction-2027/page.tsx`, `components/auction/*` | viewer page |
| `app/admin/auction-2027/page.tsx` | auction console |
| `scripts/load-test-rtdb.mjs` | `npm run loadtest -- 100` |
| `scripts/firebase-ops.mjs` | `npm run fb -- rules\|anon\|seed\|status\|reset` |
