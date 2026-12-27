import { Router } from 'express';
import { answerMatchQuestion, moderateChatMessage, ModerationResult } from './ai.ts';
import {
  AuthenticatedRequest,
  extractBearerToken,
  hashPassword,
  requireAdmin,
  requireAuth,
  signToken,
  toPublicUser,
  verifyPassword,
  verifyToken,
} from './auth.ts';
import { computeMatchScoreboard } from './cricket.ts';
import { SlidingWindowRateLimiter } from './rateLimiter.ts';
import { BallSimulator, SimulateBallInput } from './simulator.ts';
import { KrikbuzzStore } from './store.ts';
import { ExtraType, PredictionBucket, ReactionKey, WicketType } from './types.ts';
import { MatchWebSocketHub } from './wsHub.ts';

const VALID_BUCKETS = new Set<PredictionBucket>(['0-5', '6-10', '11+']);
const VALID_EXTRAS = new Set<string>(['WD', 'NB', 'B', 'LB']);
const VALID_WICKETS = new Set<string>(['bowled', 'caught', 'lbw', 'run_out', 'stumped']);
const VALID_REACTIONS = new Set<ReactionKey>(['fire', 'clap', 'wicket', 'tense']);

export interface RouterDeps {
  store: KrikbuzzStore;
  wsHub: MatchWebSocketHub;
  simulator: BallSimulator;
  chatLimiter?: SlidingWindowRateLimiter;
  moderateFn?: (text: string) => Promise<ModerationResult>;
  pubsubMode?: 'redis' | 'memory';
}

export function createApiRouter(deps: RouterDeps): Router {
  const { store, wsHub, simulator } = deps;
  const chatLimiter = deps.chatLimiter ?? new SlidingWindowRateLimiter(5, 10_000);
  const moderateFn = deps.moderateFn ?? moderateChatMessage;
  const router = Router();

  // --- Health check ---
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      pubsub: deps.pubsubMode ?? 'memory',
      timestamp: new Date().toISOString(),
    });
  });

  // --- Auth: Unified login for fans & admins; public signup creates fans only ---
  router.post('/auth/signup', async (req, res) => {
    const { email, password, name } = req.body ?? {};
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 60) {
      res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
      return;
    }

    try {
      const passwordHash = await hashPassword(password);
      // Public signup always assigns the 'fan' role (M1: enforced on server)
      const user = store.createUser({ email, name, passwordHash, role: 'fan' });
      const token = signToken(user);
      res.status(201).json({ token, user: toPublicUser(user) });
    } catch (err) {
      if (err instanceof Error && err.message === 'USER_EXISTS') {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      res.status(500).json({ error: 'Failed to create account.' });
    }
  });

  router.post('/auth/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Optional env-configured admin login (ADMIN_EMAIL + ADMIN_PASSWORD)
    const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const envAdminPass = process.env.ADMIN_PASSWORD;
    if (envAdminEmail && envAdminPass && normalizedEmail === envAdminEmail) {
      const existing = store.findUserByEmail(normalizedEmail);
      const passMatch = password === envAdminPass;
      if (passMatch) {
        let adminUser = existing;
        if (!adminUser) {
          const passwordHash = await hashPassword(password);
          adminUser = store.createUser({ email: normalizedEmail, name: 'Match Admin', passwordHash, role: 'admin' });
        } else if (adminUser.role !== 'admin') {
          store.updateUserRole(adminUser.id, 'admin');
        }
        const token = signToken(adminUser);
        res.json({ token, user: toPublicUser(adminUser) });
        return;
      }
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = store.findUserByEmail(normalizedEmail);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signToken(user);
    res.json({ token, user: toPublicUser(user) });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user ? store.findUserById(req.user.sub) : undefined;
    if (!user) {
      res.status(401).json({ error: 'User session no longer exists.' });
      return;
    }
    res.json({ user: toPublicUser(user) });
  });

  // --- Matches (Required contract) ---
  router.get('/matches', (_req, res) => {
    const matches = store.listMatches().map((match) => {
      const loopBalls = store.getCurrentLoopBalls(match.id);
      const scoreboard = computeMatchScoreboard(match, loopBalls);
      return {
        ...match,
        scoreboard,
        simulatorRunning: simulator.isRunning(match.id),
        onlineCount: wsHub.getOnlineCount(match.id),
      };
    });
    res.json({ matches });
  });

  router.get('/matches/:id', (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const loopBalls = store.getCurrentLoopBalls(match.id);
    const scoreboard = computeMatchScoreboard(match, loopBalls);
    const summaries = store.getInningsSummaries(match.id, match.currentLoop);
    res.json({
      match,
      scoreboard,
      summaries,
      simulatorRunning: simulator.isRunning(match.id),
      onlineCount: wsHub.getOnlineCount(match.id),
    });
  });

  router.get('/matches/:id/balls', (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const rawSince = req.query.since;
    const since = rawSince !== undefined ? Number.parseInt(String(rawSince), 10) : 0;
    if (!Number.isFinite(since) || since < 0) {
      res.status(400).json({ error: 'Query parameter "since" must be a non-negative integer.' });
      return;
    }
    const balls = store.getBalls(match.id, { since });
    res.json({ balls, lastSeq: match.nextSeq - 1 });
  });

  // --- Predictions & Leaderboard (Required contract) ---
  router.post('/matches/:id/predictions', requireAuth, (req: AuthenticatedRequest, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const { innings, over, bucket } = req.body ?? {};
    if (innings !== 1 && innings !== 2) {
      res.status(400).json({ error: 'Innings must be 1 or 2.' });
      return;
    }
    if (!Number.isInteger(over) || over < 1 || over > match.maxOvers) {
      res.status(400).json({ error: `Over must be an integer between 1 and ${match.maxOvers}.` });
      return;
    }
    if (!VALID_BUCKETS.has(bucket)) {
      res.status(400).json({ error: 'Bucket must be one of "0-5", "6-10", or "11+".' });
      return;
    }

    if (store.hasOverStarted(match.id, match.currentLoop, innings, over)) {
      res.status(409).json({ error: `Predictions for innings ${innings}, over ${over} are locked because the over has already started.` });
      return;
    }

    try {
      const prediction = store.createPrediction({
        matchId: match.id,
        loopNumber: match.currentLoop,
        userId: req.user!.sub,
        userName: req.user!.name,
        innings,
        over,
        bucket,
      });
      res.status(201).json({ prediction });
    } catch (err) {
      if (err instanceof Error && err.message === 'DUPLICATE_PREDICTION') {
        res.status(409).json({ error: `You already submitted a prediction for innings ${innings}, over ${over}.` });
        return;
      }
      res.status(500).json({ error: 'Could not save prediction.' });
    }
  });

  router.get('/matches/:id/predictions/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const predictions = store.getUserPredictions(match.id, req.user!.sub);
    res.json({ predictions });
  });

  router.get('/matches/:id/leaderboard', (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const leaderboard = store.getLeaderboard(match.id);
    res.json({ leaderboard });
  });

  // --- Fan Chat with Rate Limit + AI Moderation (Required contract) ---
  router.get('/matches/:id/chat', (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const messages = store.getChatMessages(match.id, 60);
    res.json({ messages });
  });

  router.post('/matches/:id/chat', requireAuth, async (req: AuthenticatedRequest, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const rawText = req.body?.text;
    if (typeof rawText !== 'string' || !rawText.trim()) {
      res.status(400).json({ error: 'Message text cannot be empty.' });
      return;
    }
    const text = rawText.trim();
    if (text.length > 300) {
      res.status(400).json({ error: 'Message must be 300 characters or fewer.' });
      return;
    }

    // M5 Rate limit: 5 messages per 10 seconds per user
    const rateCheck = chatLimiter.check(req.user!.sub);
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(rateCheck.retryAfterMs / 1000)));
      res.status(429).json({
        error: `Slow down! Limit is 5 messages per 10 seconds. Try again in ${Math.ceil(rateCheck.retryAfterMs / 1000)}s.`,
        retryAfterMs: rateCheck.retryAfterMs,
      });
      return;
    }

    // M5 AI Moderation: returns HTTP 422 on abusive content
    const moderation = await moderateFn(text);
    if (moderation.abusive) {
      res.status(422).json({
        error: 'Message blocked by chat moderation.',
        reason: moderation.reason,
      });
      return;
    }

    const message = store.addChatMessage({
      matchId: match.id,
      userId: req.user!.sub,
      userName: req.user!.name,
      userRole: req.user!.role,
      text,
    });

    await wsHub.broadcast({
      type: 'chat',
      matchId: match.id,
      message,
    });

    res.status(201).json({ message, remainingInWindow: rateCheck.remaining });
  });

  // --- Ask the Match (Grounded Q&A, Required contract) ---
  router.post('/matches/:id/ask', async (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const rawQuestion = req.body?.question;
    if (typeof rawQuestion !== 'string' || rawQuestion.trim().length < 2) {
      res.status(400).json({ error: 'Please ask a valid question about this match.' });
      return;
    }
    const question = rawQuestion.trim().slice(0, 400);
    const loopBalls = store.getCurrentLoopBalls(match.id);
    const scoreboard = computeMatchScoreboard(match, loopBalls);
    const summaries = store.getInningsSummaries(match.id, match.currentLoop);

    try {
      const result = await answerMatchQuestion(question, match, scoreboard, loopBalls, summaries);
      res.json({
        answer: result.answer,
        grounded: result.grounded,
        lastSeq: scoreboard.lastSeq,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to answer question right now.';
      if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        res.status(503).json({
          error: 'AI service key is not configured. Check Settings > Secrets for GEMINI_API_KEY.',
        });
        return;
      }
      res.status(502).json({ error: 'Could not reach AI service to answer this question. Please try again.' });
    }
  });

  // --- Admin-only ball simulator endpoint (Required contract) ---
  router.post('/matches/:id/simulate', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const action = req.body?.action;
    if (action === 'pause') {
      simulator.pauseMatchLoop(match.id);
      res.json({ status: 'paused', simulatorRunning: false });
      return;
    }
    if (action === 'start') {
      simulator.startMatchLoop(match.id);
      res.json({ status: 'running', simulatorRunning: true });
      return;
    }
    if (action === 'reset') {
      const next = store.startNextLoop(match.id);
      if (next) {
        const freshSb = computeMatchScoreboard(next, []);
        await wsHub.broadcast({
          type: 'match_loop',
          matchId: match.id,
          loopNumber: next.currentLoop,
          scoreboard: freshSb,
        });
        res.json({ status: 'reset', loopNumber: next.currentLoop, scoreboard: freshSb });
        return;
      }
    }

    // Optional deterministic override for admin testing / edge cases
    let override: SimulateBallInput | undefined;
    if (
      req.body &&
      (req.body.runsOffBat !== undefined ||
        req.body.runs !== undefined ||
        req.body.extraType !== undefined ||
        req.body.isWicket !== undefined)
    ) {
      const extraType: ExtraType =
        typeof req.body.extraType === 'string' && VALID_EXTRAS.has(req.body.extraType)
          ? (req.body.extraType as ExtraType)
          : null;
      const wicketType: WicketType =
        typeof req.body.wicketType === 'string' && VALID_WICKETS.has(req.body.wicketType)
          ? (req.body.wicketType as WicketType)
          : null;
      override = {
        runsOffBat: Number(req.body.runsOffBat ?? req.body.runs ?? 0),
        extraType,
        extraRuns: req.body.extraRuns !== undefined ? Number(req.body.extraRuns) : undefined,
        isWicket: Boolean(req.body.isWicket),
        wicketType,
      };
    }

    try {
      const result = await simulator.simulateNextBall(match.id, override);
      res.status(201).json(result);
    } catch (err) {
      console.error('[simulate] error:', err);
      res.status(500).json({ error: 'Simulation step failed.' });
    }
  });

  // --- Live Fan Poll ---
  router.get('/matches/:id/poll', (req, res) => {
    const poll = store.getMatchPoll(req.params.id);
    if (!poll) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    res.json({ poll });
  });

  router.post('/matches/:id/poll', async (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const { optionId, voterId } = req.body ?? {};
    const token = extractBearerToken(req);
    const payload = token ? verifyToken(token) : null;
    const voterKey = payload?.sub || (typeof voterId === 'string' && voterId.trim() ? voterId.trim().slice(0, 64) : req.ip || 'anon');

    if (typeof optionId !== 'string' || !optionId.trim()) {
      res.status(400).json({ error: 'Please select a valid poll option.' });
      return;
    }
    try {
      const poll = store.castPollVote(match.id, voterKey, optionId.trim());
      if (poll) {
        await wsHub.broadcast({ type: 'poll_update', matchId: match.id, poll });
      }
      res.json({ poll, myVote: optionId.trim() });
    } catch {
      res.status(400).json({ error: 'Invalid poll option.' });
    }
  });

  // --- Live Crowd Reactions ---
  router.get('/matches/:id/reactions', (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    res.json({ reactions: store.getReactions(match.id) });
  });

  router.post('/matches/:id/reactions', async (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const reaction = req.body?.reaction as ReactionKey;
    if (!VALID_REACTIONS.has(reaction)) {
      res.status(400).json({ error: 'Invalid reaction type.' });
      return;
    }
    const reactions = store.addReaction(match.id, reaction);
    await wsHub.broadcast({ type: 'reaction_update', matchId: match.id, reactions, latest: reaction });
    res.json({ reactions });
  });

  // Verify Bearer token state without exposing internals
  router.get('/auth/verify', (req, res) => {
    const token = extractBearerToken(req);
    const payload = token ? verifyToken(token) : null;
    res.json({ authenticated: Boolean(payload), role: payload?.role ?? null });
  });

  return router;
}
