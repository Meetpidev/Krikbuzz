# Krikbuzz Live — Architecture & Engineering Design

This document describes the system architecture, real-time data flow, data model, scaling strategy, security model, failure modes, and key engineering trade-offs behind **Krikbuzz Live**.

---

## 1. System Overview

Krikbuzz Live is a real-time, mobile-first cricket match centre engineered around three core guarantees:

1. **Sub-second fan-out**: Every delivery recorded on the server is broadcast immediately over WebSockets to all connected viewers of that match.
2. **Lossless reconnect catch-up**: Clients track the last processed integer sequence number (`seq`) and request missed balls strictly after `seq` on reconnect before resuming live events.
3. **Non-blocking intelligence**: Commentary generation, chat moderation, grounded Q&A, and innings summaries never stall the live ball feed.

### High-Level Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Web Client (React + Tailwind CSS v4 + PWA)"]
        UI["Scoreboard / Analytics / Feed / Predict / Chat / Ask"]
        Hook["useMatchStream\n(Auto-reconnect + seq dedupe)"]
        Cache["Offline Scorecard Cache\n(localStorage + Workbox SW)"]
        Speech["Web Speech API\n(Audio commentary + Voice Ask)"]
    end

    subgraph Server["Node.js + Express + ws Server (server.ts)"]
        REST["REST API Router\n(backend/routes.ts)"]
        Auth["Auth & RBAC\n(scrypt + HMAC-SHA256 JWT)"]
        RL["Sliding-Window Limiter\n(5 msgs / 10s per user)"]
        Sim["Ball Simulator\n(demo match, every 2.8s)"]
        Engine["Pure Cricket Engine\n(backend/cricket.ts)"]
        Hub["MatchWebSocketHub\n(/ws?matchId=<id>&since=<seq>)"]
        Store["KrikbuzzStore\n(Atomic JSON persistence)"]
        AI["LLM Service\n(Commentary, Moderation, Ask, Summary)"]
    end

    subgraph Scale["Optional External Infrastructure"]
        Redis[("Redis Pub/Sub\n(krikbuzz:ws:events)")]
        Neon[("Neon PostgreSQL\n(backend/migrations/neon_schema.sql)")]
    end

    UI --> REST
    UI --> Speech
    UI --> Cache
    Hook <-->|"WebSocket /ws"| Hub
    REST --> Auth
    REST --> RL
    REST --> Store
    REST --> Engine
    REST --> AI
    REST -->|"Broadcast events"| Hub
    Sim -->|"Append delivery + monotonic seq"| Store
    Sim --> Engine
    Sim -->|"Immediate ball fan-out"| Hub
    Sim -.->|"Async, non-blocking"| AI
    AI -.->|"Update commentary & broadcast"| Hub
    Hub <-->|"Multi-instance fan-out (REDIS_URL)"| Redis
    Store -.->|"Production schema parity"| Neon
```

---

## 2. Repository Structure & Separation of Concerns

```text
├── server.ts                         # Single HTTP/WS bootstrapper (Express + Vite/static + MatchWebSocketHub)
├── backend/
│   ├── types.ts                      # Canonical backend domain interfaces
│   ├── cricket.ts                    # Pure, deterministic scoring & prediction bucket engine
│   ├── auth.ts                       # scrypt hashing, timing-safe check, HMAC-SHA256 JWT, RBAC middleware
│   ├── rateLimiter.ts                # Per-user sliding-window limiter (5 messages / 10 seconds)
│   ├── store.ts                      # Atomic file-backed repository with Neon-compatible entities
│   ├── migrations/
│   │   └── neon_schema.sql           # PostgreSQL DDL migration for Neon deployments
│   ├── redisBus.ts                   # PubSubBus interface (MemoryBus default + RESP RedisBus)
│   ├── wsHub.ts                      # WebSocket upgrade handler, catch-up replay, idempotency, presence
│   ├── simulator.ts                  # Continuous demo match loop (2.8s/ball, forever looping)
│   ├── ai.ts                         # Non-blocking commentary, moderation (422), Ask Q&A, innings summary
│   ├── routes.ts                     # All REST routes matching the public contract
│   └── __tests__/                    # Unit (cricket, auth) + HTTP/WS integration tests
└── frontend/
    ├── types.ts                      # Mirror of public API/WS DTOs
    ├── api.ts                        # Typed HTTP client + offline snapshot helpers
    ├── utils/speech.ts               # Browser SpeechSynthesis controller with GC-safe utterance ref
    ├── hooks/                        # useMatchStream, useTheme, useOnlineStatus, usePWAInstall
    └── components/                   # Modular, responsive, dark-mode-ready UI components
```

**Design principle:** `backend/cricket.ts` has zero I/O dependencies. Given a `MatchRecord` and an ordered slice of `BallRecord[]`, `computeMatchScoreboard()` deterministically derives every run, wicket, over, extra, strike rate, economy, fall of wicket, over breakdown, target, and required run rate. This eliminates drift between stored deliveries and displayed totals.

---

## 3. Real-Time Delivery, Reconnect Catch-Up & Non-Blocking Commentary

```mermaid
sequenceDiagram
    autonumber
    participant Sim as BallSimulator
    participant Store as KrikbuzzStore
    participant Hub as MatchWebSocketHub
    participant Bus as PubSubBus (Memory / Redis)
    participant C1 as Connected Fan
    participant C2 as Reconnecting Fan (since=40)
    participant AI as Commentary Generator

    Sim->>Store: appendBall(matchId, payload) -> seq=42
    Sim->>Hub: broadcast({ type: "ball", seq: 42, ball, scoreboard })
    Hub->>Bus: publish("krikbuzz:ws:events", payload)
    Bus-->>Hub: deliverLocal(event)
    Hub->>C1: WS frame { type: "ball", seq: 42 } (< 1s)

    par Non-blocking commentary enrichment
        Sim->>AI: generateBallCommentary(ball)
        AI-->>Sim: 1-line grounded commentary
        Sim->>Store: updateBallCommentary(matchId, 42, text)
        Sim->>Hub: broadcast({ type: "commentary", seq: 42, commentary })
        Hub->>C1: WS frame { type: "commentary", seq: 42 }
    end

    Note over C2,Hub: Fan drops network at seq=40 and reconnects
    C2->>Hub: WS connect /ws?matchId=demo&since=40
    Hub->>Store: getBalls("demo", { since: 40 }) -> [41, 42]
    Hub->>C2: WS frame { type: "ball", seq: 41 }
    Hub->>C2: WS frame { type: "ball", seq: 42 }
    Note over Hub: meta.lastSentSeq = 42 (idempotency guard)
    Hub->>C2: WS frame { type: "snapshot", scoreboard, lastSeq: 42, ... }
    Note over C2: Live seq=43 arrives later -> delivered cleanly once
```

### Ordering & Deduplication Guarantees
- **Monotonic sequence numbers**: `match.nextSeq` increments forever per match, even across infinite demo match loops (`loopNumber` increments when a match restarts).
- **Server-side guard**: `MatchWebSocketHub.deliverLocal()` tracks `client.lastSentSeq` per socket and skips any live `ball` event where `event.seq <= client.lastSentSeq`.
- **Client-side guard**: `useMatchStream` merges REST and WS deliveries into a `Map<number, BallRecord>` keyed by `seq` and sorts ascending, guaranteeing zero duplicates and strict order even under concurrent catch-up + live arrival.
- **Heartbeat**: Server pings every 25s and terminates stale sockets, keeping `onlineCount` presence accurate.

---

## 4. Prediction Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Open: Fan submits { innings, over, bucket }
    note right of Open: Allowed only before ball 1 of that over\nUnique per (match, loop, user, innings, over)
    Open --> Rejected409: Over already started or duplicate pick
    Open --> Scored: 6th legal ball of the over completes
    Scored --> Exact10: bucket == actualBucket (+10 pts)
    Scored --> Adjacent3: |bucketIdx - actualIdx| == 1 (+3 pts)
    Scored --> Miss0: Otherwise (0 pts)
    Exact10 --> LeaderboardBroadcast
    Adjacent3 --> LeaderboardBroadcast
    Miss0 --> LeaderboardBroadcast
    LeaderboardBroadcast --> [*]
```

- Buckets: `0-5` (index 0), `6-10` (index 1), `11+` (index 2).
- Scoring triggers atomically inside the ball-ingestion flow as soon as legal balls in the over reach `6`.
- Updated rankings are pushed to all viewers via `{ type: "leaderboard_update", innings, over, actualRuns, leaderboard }`.

---

## 5. Data Model (ERD)

The in-process repository (`backend/store.ts`) mirrors the relational schema in `backend/migrations/neon_schema.sql` column-for-column so migrating to Neon PostgreSQL requires no domain redesign.

```mermaid
erDiagram
    USERS ||--o{ PREDICTIONS : submits
    USERS ||--o{ CHAT_MESSAGES : posts
    MATCHES ||--o{ BALLS : records
    MATCHES ||--o{ PREDICTIONS : hosts
    MATCHES ||--o{ CHAT_MESSAGES : contains
    MATCHES ||--o{ INNINGS_SUMMARIES : generates

    USERS {
        text id PK
        text email UK
        text name
        text password_hash
        text role "fan | admin"
        timestamptz created_at
    }

    MATCHES {
        text id PK
        text title
        text series
        text venue
        text format
        int max_overs
        text status "live | innings_break | completed"
        jsonb teams_json
        text toss
        int next_seq
        int current_loop
    }

    BALLS {
        text id PK
        text match_id FK
        int seq "UNIQUE(match_id, seq)"
        int loop_number
        smallint innings "1 | 2"
        int over_num
        smallint ball_in_over "0..6"
        int legal_ball_index
        text batter
        text non_striker
        text bowler
        smallint runs_off_bat
        smallint extra_runs
        smallint total_runs
        text extra_type "WD | NB | B | LB | null"
        boolean is_legal
        boolean is_wicket
        text wicket_type
        text commentary
        text commentary_status "pending | ready | error"
    }

    PREDICTIONS {
        text id PK
        text match_id FK
        int loop_number
        text user_id FK
        smallint innings
        int over_num
        text bucket "0-5 | 6-10 | 11+"
        text status "open | scored"
        int actual_runs
        text actual_bucket
        smallint points "10 | 3 | 0"
        text outcome "exact | adjacent | miss"
    }

    CHAT_MESSAGES {
        text id PK
        text match_id FK
        text user_id FK
        text user_name
        text user_role
        text text "max 300 chars"
        timestamptz created_at
    }

    INNINGS_SUMMARIES {
        text id PK
        text match_id FK
        int loop_number
        smallint innings "UNIQUE(match_id, loop_number, innings)"
        text batting_team_code
        text score_line
        text headline
        jsonb highlights
    }
```

Additional ephemeral/realtime collections maintained on `PersistedDatabase`:
- **`polls`**: Per-match single-vote-per-client winner poll (`votesByClient` keyed by authenticated user ID or client voter ID).
- **`reactions`**: Per-match live crowd pulse counters (`fire`, `clap`, `wicket`, `tense`).

### Key Indexes (Neon SQL)
- `UNIQUE (match_id, seq)` + `idx_balls_match_seq` — fast `since=<seq>` catch-up scans.
- `idx_balls_match_loop_innings` — fast scoreboard derivation for the active loop/innings.
- `UNIQUE (match_id, loop_number, user_id, innings, over_num)` — guarantees one prediction per fan per over at the database layer.
- `idx_chat_match_created` — fast latest-50 chat hydration.

---

## 6. Scaling Across Multiple Instances (Redis Pub/Sub)

```mermaid
flowchart LR
    LB["Load Balancer\n(Sticky WS optional)"]
    subgraph I1["Instance A (PORT=3000)"]
        HubA["MatchWebSocketHub A"]
        SimA["Ball Simulator (leader)"]
    end
    subgraph I2["Instance B (PORT=3001)"]
        HubB["MatchWebSocketHub B"]
    end
    Redis[("Redis\nPUBLISH / SUBSCRIBE\nkrikbuzz:ws:events")]
    DB[("Shared DB\nNeon PostgreSQL")]

    LB --> HubA
    LB --> HubB
    SimA --> DB
    SimA --> HubA
    HubA -->|"PUBLISH"| Redis
    Redis -->|"MESSAGE"| HubA
    Redis -->|"MESSAGE"| HubB
    HubA --> FansA["Fans on A"]
    HubB --> FansB["Fans on B"]
```

- `backend/redisBus.ts` implements a zero-dependency RESP protocol client (`net`/`tls`) supporting `redis://` and `rediss://` (TLS + AUTH).
- When `REDIS_URL` is absent or unreachable, it falls back gracefully to `MemoryBus` (in-process `EventEmitter`) and reports `"pubsub": "memory"` on `GET /api/health`.
- When running 2+ instances, only one designated leader runs the demo simulator loop while both instances share the same persistent DB and Redis pub/sub channel.

---

## 7. Security, Auth & Abuse Protection

| Concern | Implementation |
| --- | --- |
| Password storage | Per-user random 16-byte salt + `crypto.scryptSync` + `crypto.timingSafeEqual` verification |
| Session tokens | Stateless HMAC-SHA256 signed JWT Bearer tokens (`exp`, `sub`, `role`), kept **in React memory** (not `localStorage`) |
| Unified auth & RBAC | Single `/api/auth/login` endpoint for both fans and admins (`ADMIN_EMAIL`/`ADMIN_PASSWORD` env vars); `/api/auth/signup` strictly forces `role: 'fan'`; `/api/matches/:id/simulate` enforces `401` (unauth) and `403` (fan) server-side |
| Chat rate limit | `SlidingWindowRateLimiter`: 5 messages per 10s per `userId`, returning HTTP `429` with `retryAfterMs` |
| Chat moderation | Server-side moderation check blocks abusive/toxic messages with HTTP `422` (`reason` returned); guarded with a `3500ms` timeout plus fast local safety checks so moderation never hangs chat |
| Input validation | Strict type/length/enum checks on buckets (`0-5`, `6-10`, `11+`), chat text (`<= 300` chars), poll options, reactions, and `seq` integers |
| Secret isolation | API keys (`GEMINI_API_KEY`, `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `ADMIN_PASSWORD`) remain exclusively server-side |
| XSS protection | React safe bindings everywhere; zero `dangerouslySetInnerHTML` |

---

## 8. Key Frontend Features & Client Architecture

- **Real-time Scoreboard Hero**: Floodlit stadium banner, live ball flash (`FOUR!`, `SIX!`, `WICKET!`), current over chips, crease stats, online viewer count, and one-tap **Share / Copy Live Score**.
- **Live Analytics (`MatchAnalytics.tsx`)**:
  - **Projected Total / Chase Equation**: 1st innings projections at CRR / 10.0 / 12.0 RPO; 2nd innings required runs, balls remaining, and RRR.
  - **Current Duel**: Head-to-head striker vs bowler stats (runs, balls, SR, dots, 4s/6s, dismissals) aggregated from stored balls.
  - **Manhattan SVG Chart**: Vertical column chart of runs per over with wicket dots and big-over highlighting.
  - **Phase Breakdown**: Powerplay / Middle / Death scoring rates, wickets, and boundaries computed dynamically for any `maxOvers`.
  - **Partnership Timeline**: Every partnership between wickets with proportional progress bars.
- **Win Probability & Fan Engagement (`MatchInsights.tsx`)**: Momentum-based win probability bar, unbroken partnership counter, crowd pulse reactions, and live single-vote fan poll.
- **Cumulative Run Worm & Distribution (`WormChart.tsx`)**: Dual-innings SVG worm chart with wicket dots + active-innings outcome bar (`0s`, `1s`, `2s/3s`, `4s`, `6s`, extras).
- **Audio Commentary (`utils/speech.ts`)**: Synchronously unlocked Web Speech synthesis inside user click gesture, prefers `en-IN` / `en-GB` / `en-US`, retains an utterance reference to avoid Chrome GC drops, and uses a factual fallback line whenever rich commentary is still pending.
- **Milestone Alerts & Keyboard Shortcuts**: Automatic once-per-loop toast notifications (team 50/100/150, batter 50/100, bowler 3+/5+ wickets) and desktop shortcuts (`1`–`4` tabs, `M` audio, `C` copy score, `D` theme, `?` modal).
- **Responsive Multi-Device Layout & PWA**: Mobile thumb-zone bottom bar, horizontally scrollable match/filter tabs, `min-w-0` flexbox inputs, viewport-safe scrollable auth modal, offline scorecard snapshot cache, and installable manifest.

---

## 9. Failure Modes & Edge Cases

| Edge Case | Handling |
| --- | --- |
| Wide / No-ball extras | `isLegal = false`; excluded from over count (`overs`) and 6-ball completion check; runs still added to team total, extras breakdown, and bowler conceded runs |
| Zero legal balls bowled | `runRate` returns `0.00` instead of `NaN`/`Infinity` |
| Client disconnects mid-over | Reconnects with exponential backoff and sends `?since=<lastSeq>`, receiving every missed ball in strict order before live frames |
| Duplicate delivery race during reconnect | Server `lastSentSeq` guard + client `Map<seq, BallRecord>` deduplication ensure idempotent rendering |
| LLM commentary slow or unavailable | Ball is stored & broadcast immediately with `commentaryStatus: 'pending'`; commentary failure degrades gracefully to factual fallback without blocking the feed |
| Unanswerable "Ask the match" question | Grounded strictly against stored match facts; refuses speculation (e.g., weather, future predictions) instead of inventing numbers |
| Browser speech blocked or paused | Speech engine unlocks synchronously inside click gesture, calls `resume()` if paused, and holds `activeUtterance` until `onend`/`onerror` |
| Offline viewer | Service worker + `localStorage` snapshot renders the last cached scoreboard with an offline status banner |
| Short laptop viewports / 320px phones | Auth modal caps height to `calc(100dvh - 1.5rem)` with internal scroll; toolbars wrap cleanly; reaction & prediction grids adapt from 1–2 cols on mobile to 3–4 cols on wider screens |

---

## 10. Engineering Trade-offs & Decisions

1. **Atomic JSON store (`backend/store.ts`) + Neon DDL vs. mandatory hosted DB at boot**
   - *Choice*: Ship with a zero-setup atomic JSON file store (`.data/krikbuzz-db.json`, temp-file + atomic rename) alongside a complete Neon PostgreSQL migration (`backend/migrations/neon_schema.sql`).
   - *Why*: Guarantees instant local boot, deterministic integration tests, and durable restarts without external database provisioning blockers, while preserving exact relational parity for production Neon Postgres.
   - *Trade-off*: Single-node JSON persistence does not support concurrent multi-instance writes; production scale-out swaps `store.ts` behind a Postgres adapter using `DATABASE_URL`.

2. **Native WebSocket (`ws`) vs. Socket.IO**
   - *Choice*: Lightweight `ws` server mounted via HTTP `upgrade` on `/ws`.
   - *Why*: Satisfies the exact `/ws?matchId=<id>&since=<seq>` wire contract, minimal overhead, zero custom handshake framing, and works seamlessly with automated test clients and browsers.
   - *Trade-off*: Reconnection backoff and `since` tracking are implemented explicitly in `useMatchStream.ts` (~100 lines) rather than hidden inside Socket.IO abstractions.

3. **Zero-dependency RESP Redis client vs. `ioredis`**
   - *Choice*: Compact `net`/`tls` RESP pub/sub module with automatic in-memory fallback.
   - *Why*: Zero extra dependency footprint while demonstrating real multi-instance pub/sub semantics (`PUBLISH`/`SUBSCRIBE`) over TCP/TLS.
   - *Trade-off*: Covers pub/sub messaging only (not cluster failover or pipelined caching); high-throughput production fleets would switch to `ioredis`.

4. **JWT in React memory vs. `localStorage`**
   - *Choice*: Keep Bearer tokens strictly in React state memory.
   - *Why*: Eliminates persistent token theft exposure via XSS in browser storage.
   - *Trade-off*: Reloading the tab signs the user out; production deployments typically pair short-lived access tokens with `HttpOnly; SameSite=Lax` refresh cookies.

5. **Non-blocking commentary enrichment vs. inline generation**
   - *Choice*: Broadcast raw ball first, enrich commentary asynchronously, broadcast a separate `commentary` patch event.
   - *Why*: Guarantees sub-second live score updates even when external LLM latency spikes to several seconds or fails completely.
   - *Trade-off*: Clients must handle two-phase rendering (brief `pending` state or factual fallback, then enriched line).

6. **Browser Web Speech API vs. Cloud TTS**
   - *Choice*: Built-in `SpeechSynthesis` API in `frontend/utils/speech.ts`.
   - *Why*: Zero latency, zero streaming bandwidth/API cost, works immediately per device.
   - *Trade-off*: Voice naturalness and availability vary across browsers and operating systems.

7. **Pure event-sourced scoreboard vs. mutable counters**
   - *Choice*: Derive `MatchScoreboard` from `BallRecord[]` via pure functions in `backend/cricket.ts`.
   - *Why*: Eliminates desync bugs across wickets, extras, strike rotation, and retries; makes unit testing exact and exhaustive.
   - *Trade-off*: O(N) scan over current-loop deliveries (negligible for T6–T20 matches of 36–120+ balls; easily memoized or checkpointed per over for Test matches).

8. **Deterministic analytics from ball log vs. separate analytics tables**
   - *Choice*: Compute Manhattan chart, phase breakdown, partnerships, projected scores, and batter-vs-bowler matchups directly on the client from live balls.
   - *Why*: Guarantees every chart updates in the exact same render frame as the scoreboard with zero extra API round-trips or stale data.

---

## 11. Testing Strategy

Automated suite (`npm test`) runs with Node's native test runner (`node --import tsx --test backend/__tests__/*.test.ts`):

- **`cricket.test.ts`**: Overs formatting (legal balls only), extras handling (`WD`/`NB`/`B`/`LB`), zero-ball run rate safety, prediction bucket mapping & scoring (`10`/`3`/`0`), full scoreboard derivation, and badge formatting.
- **`auth.test.ts`**: `scrypt` password hashing & verification, JWT signing/tamper rejection, and sliding-window rate limiter boundaries (`5` allowed, `6th` blocked within `10s`).
- **`api.integration.test.ts`**: End-to-end HTTP + real WebSocket server checks covering `/api/health`, signup/login & RBAC (`401`/`403` on `/simulate`), prediction locking (`409`) & scoring, `GET /balls?since=<seq>`, WS reconnect catch-up order & idempotency, chat moderation (`422`) & rate limit (`429`), live fan poll, and crowd reactions.

---

## 12. Production Roadmap

- Replace JSON persistence inside `backend/store.ts` with a `pg` connection pool targeting Neon PostgreSQL (`DATABASE_URL`).
- Add `HttpOnly` refresh cookies and CSRF protection for persistent cross-tab login sessions.
- Move rate limiter state to Redis sorted sets (`ZREMRANGEBYSCORE` / `ZCARD`) for cluster-wide enforcement across instances.
- Add Web Push (VAPID) server subscriptions for background wicket notifications when tabs are closed.
- Add leader election (Redis lock) for the simulator when deploying 2+ backend replicas.
