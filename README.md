# Krikbuzz Live

A real-time, mobile-first cricket match centre featuring live WebSocket ball streaming, over predictions, a live leaderboard, moderated fan chat, non-blocking commentary, grounded "Ask the match" Q&A (with voice input), live win probability, projected totals & chase calculator, batter-vs-bowler matchups, Manhattan & worm SVG charts, phase breakdowns, partnership timelines, crowd reactions, live fan polls, spoken audio commentary, milestone alerts, keyboard shortcuts, dark mode, and offline-capable PWA scorecard support.

Live Link: https://krikbuzz-kpck-fktnrxpac-meetpidevs-projects.vercel.app/

> Looking for system diagrams, ERD data model, scaling design, failure modes, and engineering trade-offs? See **[ARCHITECTURE.md](./ARCHITECTURE.md)**.

## Folder Structure

```text
├── ARCHITECTURE.md              # Diagrams, data model ERD, scaling, security, and trade-offs
├── backend/                     # Node.js + Express + WebSocket API & domain logic
│   ├── ai.ts                    # Server-side commentary, moderation, Q&A, and innings summaries
│   ├── auth.ts                  # Scrypt password hashing, HMAC-SHA256 JWT, role middleware
│   ├── cricket.ts               # Pure scoring engine (overs, legal balls, extras, run rate, buckets)
│   ├── migrations/
│   │   └── neon_schema.sql      # Production Neon PostgreSQL DDL migration
│   ├── rateLimiter.ts           # Sliding-window rate limiter (5 msgs / 10s per user)
│   ├── redisBus.ts              # Optional Redis RESP pub/sub bus for multi-instance WS scaling
│   ├── routes.ts                # REST API router for auth, matches, predictions, poll, reactions, chat, ask
│   ├── simulator.ts             # Always-live demo ball simulator (< 3s interval, monotonic seq)
│   ├── store.ts                 # Atomic persistent repository (Neon-compatible domain model)
│   ├── types.ts                 # Shared backend domain types
│   ├── wsHub.ts                 # WebSocket hub (/ws?matchId=<id>&since=<seq>)
│   └── __tests__/               # Unit & HTTP/WebSocket integration test suite
├── frontend/                    # React + Tailwind CSS v4 mobile-first web client
│   ├── api.ts                   # Typed fetch client + offline scorecard snapshot cache
│   ├── App.tsx                  # Root layout, responsive bottom bar, milestones, shortcuts, audio, theme
│   ├── types.ts                 # Frontend TypeScript types
│   ├── utils/
│   │   └── speech.ts            # Web Speech API commentary controller (gesture-unlocked, GC-safe)
│   ├── hooks/
│   │   ├── useMatchStream.ts    # Auto-reconnecting WS hook with seq catch-up & dedupe
│   │   ├── useOnlineStatus.ts   # Network connectivity detector
│   │   ├── usePWAInstall.ts     # In-app PWA install prompt (Chromium + iOS Safari)
│   │   └── useTheme.ts          # Light / Dark mode toggle synced with <html class="dark">
│   └── components/              # ScoreboardHero, MatchAnalytics, MatchInsights, WormChart, BallFeed,
│                                # ScorecardPanel, PredictionsPanel, FanChatPanel, AskMatchPanel,
│                                # AdminSimControls, AuthModal, ShortcutsModal, PWAControls
├── public/                      # PWA icons & SVG brand mark
├── src/                         # Vite entry wrapper (main.tsx, index.css)
└── server.ts                    # Express + HTTP + WebSocket entrypoint on port 3000
```

## API & WebSocket Contract

| Endpoint | Method | Auth | Description |
| --- | --- | --- | --- |
| `/api/health` | `GET` | Public | Returns `{ "status": "ok", "pubsub": "memory" \| "redis" }` |
| `/api/auth/signup` | `POST` | Public | `{ email, password, name }` → `{ token, user }` (creates `fan` accounts only) |
| `/api/auth/login` | `POST` | Public | Unified login for both fan & admin accounts → `{ token, user }` |
| `/api/auth/me` | `GET` | Bearer | Returns the signed-in user |
| `/api/matches` | `GET` | Public | Lists live matches including always-live `demo` |
| `/api/matches/:id` | `GET` | Public | Returns match metadata, full scoreboard, and innings summaries |
| `/api/matches/:id/balls?since=<seq>` | `GET` | Public | Returns `{ "balls": [...] }` strictly after `seq`, ascending |
| `/ws?matchId=<id>&since=<seq>` | `WS` | Public | Replays missed balls in order, then streams live `{ type: "ball", seq, ... }` |
| `/api/matches/:id/predictions` | `POST` | Bearer | `{ innings, over, bucket }` where bucket is `0-5`, `6-10`, or `11+` |
| `/api/matches/:id/predictions/me` | `GET` | Bearer | User's predictions for the match |
| `/api/matches/:id/leaderboard` | `GET` | Public | Returns ranked prediction leaderboard |
| `/api/matches/:id/chat` | `GET` / `POST` | Public / Bearer | Realtime chat; rate-limited (`429`) and moderated (`422`) |
| `/api/matches/:id/ask` | `POST` | Public | `{ question }` → `{ answer, grounded }` strictly from stored match data |
| `/api/matches/:id/poll` | `GET` / `POST` | Public | Live "Who wins?" fan poll broadcast over WebSocket |
| `/api/matches/:id/reactions` | `GET` / `POST` | Public | Live crowd pulse reactions broadcast over WebSocket |
| `/api/matches/:id/simulate` | `POST` | **Admin only** | Steps/injects balls, pauses/resumes, or resets loop (`401`/`403` enforced) |

## Key Features

- **Unified Authentication & RBAC**: Single Sign In form for both fans and admins (`ADMIN_EMAIL` / `ADMIN_PASSWORD`), plus public Sign Up for fans only. Passwords are salted and hashed with `scrypt`, and Bearer JWT tokens are signed with HMAC-SHA256.
- **Realtime Scoreboard & Lossless Catch-Up**: WebSocket hub at `/ws?matchId=<id>&since=<seq>` pushes every delivery immediately and replays missed balls in ascending `seq` order on reconnect with server + client deduplication.
- **Accurate Cricket Engine**: Tracks legal deliveries only for overs (`WD` / `NB` excluded), strike rotation, extras, fall of wickets, batting/bowling figures, CRR, target, RRR, and monotonic sequence numbers across infinite demo loops.
- **Rich Match Analytics**:
  - **Projected Total & Chase Equation**: 1st innings projections at current RR, 10.0, and 12.0 RPO; 2nd innings required runs, balls remaining, and RRR.
  - **Current Duel (Striker vs Bowler)**: Live head-to-head runs, balls, strike rate, dots, 4s/6s, and dismissals.
  - **Manhattan SVG Chart**: Vertical runs-per-over column chart with wicket markers and big-over highlighting.
  - **Phase Breakdown**: Powerplay / Middle / Death scoring rates, wickets, and boundaries computed dynamically for any match length.
  - **Partnership Timeline**: Every partnership between wickets with proportional progress bars.
  - **Cumulative Run Worm & Distribution**: Dual-innings SVG worm chart + delivery breakdown (`0s`, `1s`, `2s/3s`, `4s`, `6s`, extras).
  - **Win Probability Estimator**: Live momentum bar driven by wickets in hand, scoring rate, and chase pressure.
- **Predictions & Live Leaderboard**: Predict `0-5`, `6-10`, or `11+` runs before each over starts. Locked on ball 1 (`409`), scored automatically after 6 legal balls (`10` exact, `3` adjacent, `0` miss).
- **Moderated Fan Chat**: Realtime WebSocket chat with sliding-window rate limiting (**5 msgs / 10s**, HTTP `429`) and safety moderation blocking abusive text (HTTP `422`).
- **Crowd Pulse & Live Fan Poll**: One-tap live match reactions and a single-vote-per-fan winner poll updated in real time across connected screens.
- **Commentary, Summaries, Voice & Audio**: Non-blocking one-line commentary per delivery, innings summary with 3 factual highlights, grounded "Ask the match" Q&A with microphone voice input, and gesture-unlocked spoken audio commentary mode.
- **Milestones, Share Score & Keyboard Shortcuts**: Automatic toast alerts for team 50/100/150, half-centuries, centuries, and 3+/5+ wicket hauls; one-tap shareable score copy; and desktop shortcuts (`1`–`4` tabs, `M` audio, `C` copy score, `D` theme, `?` help).
- **Responsive Multi-Device UI, PWA & Dark Mode**: Viewport-safe scrollable auth modal, thumb-zone mobile nav bar, installable web app with offline scorecard caching, opt-in wicket push notifications, and class-based light/dark theming.
- **Redis Pub/Sub Scaling**: Zero-dependency Redis RESP adapter (`backend/redisBus.ts`) for horizontal WebSocket fan-out across 2+ instances when `REDIS_URL` is configured.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `1` – `4` | Switch between Live, Scorecard, Predict, and Fan Chat tabs |
| `M` | Toggle spoken audio commentary |
| `C` | Copy live score summary to clipboard |
| `D` | Toggle light / dark theme |
| `?` | Open or close keyboard shortcuts dialog |

## Neon PostgreSQL Migration

1. Create a Neon project and copy your `DATABASE_URL` (`postgresql://...?sslmode=require`).
2. Run the schema DDL:
   ```bash
   psql "$DATABASE_URL" -f backend/migrations/neon_schema.sql
   ```
3. Configure environment variables from `.env.example`.

## Multi-Instance Scaling with Redis Pub/Sub

1. Start a Redis instance and export `REDIS_URL=redis://localhost:6379` (or `rediss://...` for TLS).
2. Run two server instances on different ports (e.g., `PORT=3000` and `PORT=3001`).
3. Verify `GET /api/health` returns `"pubsub": "redis"` on both instances. Events published on one instance fan out to WebSocket clients attached to both.

## Environment Variables

- `GEMINI_API_KEY`: Server-side LLM API key (never exposed to the browser).
- `APP_URL`: Deployed base URL.
- `DATABASE_URL`: Optional Neon PostgreSQL URL.
- `REDIS_URL`: Optional Redis URL for multi-instance WebSocket scaling.
- `ADMIN_EMAIL` / `ADMIN_PASSWORD`: Server-side admin credentials used by the unified `/api/auth/login` form.
- `JWT_SECRET`: Optional HMAC signing secret for Bearer tokens.

## Local Development & Testing

```bash
npm install
npm run dev      # Starts Express + WebSocket + Vite on http://localhost:3000
npm test         # Runs unit & HTTP/WebSocket integration test suite
npm run lint     # TypeScript type-checking
npm run build    # Builds frontend SPA (dist/) and bundled server (dist/server.mjs)
npm start        # Runs production server
```
