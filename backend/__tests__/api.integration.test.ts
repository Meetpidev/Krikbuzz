import assert from 'node:assert/strict';
import http from 'http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import WebSocket from 'ws';
import { MemoryBus } from '../redisBus.ts';
import { createApiRouter } from '../routes.ts';
import { BallSimulator } from '../simulator.ts';
import { KrikbuzzStore } from '../store.ts';
import { MatchWebSocketHub } from '../wsHub.ts';

async function jsonReq(
  baseUrl: string,
  path: string,
  opts?: { method?: string; body?: unknown; token?: string }
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts?.method ?? 'GET',
    headers: {
      ...(opts?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts?.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts?.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function collectWsMessages(url: string, minCount: number, timeoutMs = 2000): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const msgs: any[] = [];
    const timer = setTimeout(() => {
      ws.close();
      resolve(msgs);
    }, timeoutMs);

    ws.on('message', (raw) => {
      msgs.push(JSON.parse(raw.toString('utf8')));
      if (msgs.length >= minCount) {
        clearTimeout(timer);
        ws.close();
        resolve(msgs);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe('Krikbuzz Live API & WebSocket integration (M1–M6)', () => {
  let server: http.Server;
  let baseUrl: string;
  let wsBaseUrl: string;
  let store: KrikbuzzStore;
  let bus: MemoryBus;
  let wsHub: MatchWebSocketHub;
  let simulator: BallSimulator;

  let fanToken = '';
  let fan2Token = '';
  let adminToken = '';

  before(async () => {
    store = new KrikbuzzStore({ persistPath: null });
    bus = new MemoryBus();
    wsHub = new MatchWebSocketHub(store, bus);
    simulator = new BallSimulator(store, wsHub, { intervalMs: 60_000, enableAiCommentary: false });

    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createApiRouter({
        store,
        wsHub,
        simulator,
        moderateFn: async (text) =>
          /\b(idiot|abuse|slur)\b/i.test(text)
            ? { abusive: true, reason: 'Abusive language blocked.', source: 'rule' }
            : { abusive: false, reason: 'clean', source: 'rule' },
      })
    );

    server = http.createServer(app);
    await wsHub.init(server);

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    simulator.stopAll();
    await wsHub.close();
    await bus.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await jsonReq(baseUrl, '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
  });

  it('M1: supports signup, login, and enforces fan vs admin roles server-side', async () => {
    // Public signup creates fan role
    const s1 = await jsonReq(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan1@test.com', password: 'password123', name: 'Fan One', role: 'admin' },
    });
    assert.equal(s1.status, 201);
    assert.ok(s1.data.token);
    assert.equal(s1.data.user.role, 'fan'); // privilege escalation blocked!
    fanToken = s1.data.token;

    // Duplicate signup rejected with 409
    const dup = await jsonReq(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan1@test.com', password: 'password123', name: 'Fan Dup' },
    });
    assert.equal(dup.status, 409);

    // Second fan for leaderboard test
    const s2 = await jsonReq(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan2@test.com', password: 'password123', name: 'Fan Two' },
    });
    assert.equal(s2.status, 201);
    fan2Token = s2.data.token;

    // Login works
    const login = await jsonReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'fan1@test.com', password: 'password123' },
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);

    // Wrong password returns 401
    const badLogin = await jsonReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'fan1@test.com', password: 'wrong' },
    });
    assert.equal(badLogin.status, 401);

    // Simulate endpoint blocks anonymous (401) and fan (403)
    const anonSim = await jsonReq(baseUrl, '/api/matches/demo/simulate', { method: 'POST', body: {} });
    assert.equal(anonSim.status, 401);

    const fanSim = await jsonReq(baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: {},
      token: fanToken,
    });
    assert.equal(fanSim.status, 403);

    // Ensure make-admin bootstrap route is completely removed
    const removedBootstrap = await jsonReq(baseUrl, '/api/auth/bootstrap-admin', {
      method: 'POST',
      body: { email: 'hacker@test.com', password: 'adminPassword123', name: 'Evil' },
    });
    assert.equal(removedBootstrap.status, 404);

    // Unified single login endpoint authenticates env-configured admin accounts
    process.env.ADMIN_EMAIL = 'admin@test.com';
    process.env.ADMIN_PASSWORD = 'adminPassword123';
    const adminLogin = await jsonReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@test.com', password: 'adminPassword123' },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'admin');
    adminToken = adminLogin.data.token;
  });

  it('M4: locks predictions once an over starts, prevents duplicates, and scores exact/adjacent accurately', async () => {
    // Before over 1 starts: both fans predict over 1
    const p1 = await jsonReq(baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      body: { innings: 1, over: 1, bucket: '6-10' },
      token: fanToken,
    });
    assert.equal(p1.status, 201);

    const p2 = await jsonReq(baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      body: { innings: 1, over: 1, bucket: '11+' },
      token: fan2Token,
    });
    assert.equal(p2.status, 201);

    // Duplicate prediction rejected (409)
    const dup = await jsonReq(baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      body: { innings: 1, over: 1, bucket: '0-5' },
      token: fanToken,
    });
    assert.equal(dup.status, 409);

    // Bowl first legal ball (4 runs) + wide (1 run) -> over 1 now started (0.1)
    await jsonReq(baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: { runsOffBat: 4 },
      token: adminToken,
    });
    await jsonReq(baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: { extraType: 'WD', extraRuns: 1 },
      token: adminToken,
    });

    // Late prediction for over 1 must now be locked (409)
    const late = await jsonReq(baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      body: { innings: 1, over: 1, bucket: '6-10' },
      token: adminToken,
    });
    assert.equal(late.status, 409);

    // Finish over 1 with 5 more legal balls (total runs = 4 + 1(WD) + 2 + 1 + 0 + 0 + 1 = 9 -> bucket '6-10')
    for (const runs of [2, 1, 0, 0, 1]) {
      await jsonReq(baseUrl, '/api/matches/demo/simulate', {
        method: 'POST',
        body: { runsOffBat: runs },
        token: adminToken,
      });
    }

    // Check leaderboard: Fan One predicted 6-10 (exact: 10 pts), Fan Two predicted 11+ (adjacent: 3 pts)
    const lb = await jsonReq(baseUrl, '/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    assert.equal(lb.data.leaderboard.length, 2);
    assert.equal(lb.data.leaderboard[0].name, 'Fan One');
    assert.equal(lb.data.leaderboard[0].points, 10);
    assert.equal(lb.data.leaderboard[1].name, 'Fan Two');
    assert.equal(lb.data.leaderboard[1].points, 3);
  });

  it('M2 & M3: GET balls?since=<seq> and WebSocket replay missed balls in strict order without duplicates', async () => {
    // REST catch-up since seq 3
    const rest = await jsonReq(baseUrl, '/api/matches/demo/balls?since=3');
    assert.equal(rest.status, 200);
    assert.equal(rest.data.balls.length, 4); // seqs 4, 5, 6, 7
    assert.deepEqual(
      rest.data.balls.map((b: any) => b.seq),
      [4, 5, 6, 7]
    );

    // WebSocket catch-up since seq 2 should deliver balls 3,4,5,6,7 in ascending order before snapshot
    const msgs = await collectWsMessages(`${wsBaseUrl}/ws?matchId=demo&since=2`, 6, 1500);
    const ballMsgs = msgs.filter((m) => m.type === 'ball');
    assert.deepEqual(
      ballMsgs.map((m) => m.seq),
      [3, 4, 5, 6, 7]
    );
  });

  it('M5: chat blocks abuse with HTTP 422 and enforces 5 messages / 10 seconds rate limit (HTTP 429)', async () => {
    // Abusive message -> 422
    const abuse = await jsonReq(baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      body: { text: 'you are a total idiot' },
      token: fanToken,
    });
    assert.equal(abuse.status, 422);

    // Rate limit test on fresh user (fan2Token): 5 allowed, 6th returns 429
    for (let i = 1; i <= 5; i++) {
      const ok = await jsonReq(baseUrl, '/api/matches/demo/chat', {
        method: 'POST',
        body: { text: `Great shot number ${i}!` },
        token: fan2Token,
      });
      assert.equal(ok.status, 201);
    }
    const limited = await jsonReq(baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      body: { text: 'One too many!' },
      token: fan2Token,
    });
    assert.equal(limited.status, 429);
  });

  it('Live fan poll and crowd reactions persist and reject invalid inputs', async () => {
    const initialPoll = await jsonReq(baseUrl, '/api/matches/demo/poll');
    assert.equal(initialPoll.status, 200);
    assert.equal(initialPoll.data.poll.totalVotes, 0);

    const vote = await jsonReq(baseUrl, '/api/matches/demo/poll', {
      method: 'POST',
      body: { optionId: 'IND' },
      token: fanToken,
    });
    assert.equal(vote.status, 200);
    assert.equal(vote.data.poll.totalVotes, 1);

    // Same user changing vote updates total cleanly (no double-count)
    const revote = await jsonReq(baseUrl, '/api/matches/demo/poll', {
      method: 'POST',
      body: { optionId: 'AUS' },
      token: fanToken,
    });
    assert.equal(revote.status, 200);
    assert.equal(revote.data.poll.totalVotes, 1);
    assert.equal(revote.data.poll.options.find((o: any) => o.id === 'AUS').votes, 1);

    const badVote = await jsonReq(baseUrl, '/api/matches/demo/poll', {
      method: 'POST',
      body: { optionId: 'UNKNOWN' },
    });
    assert.equal(badVote.status, 400);

    const react = await jsonReq(baseUrl, '/api/matches/demo/reactions', {
      method: 'POST',
      body: { reaction: 'fire' },
    });
    assert.equal(react.status, 200);
    assert.equal(react.data.reactions.fire, 1);

    const badReact = await jsonReq(baseUrl, '/api/matches/demo/reactions', {
      method: 'POST',
      body: { reaction: 'invalid' },
    });
    assert.equal(badReact.status, 400);
  });
});
