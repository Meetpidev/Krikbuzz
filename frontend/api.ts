import {
  BallRecord,
  ChatMessage,
  ExtraType,
  InningsSummary,
  LeaderboardEntry,
  MatchInfo,
  MatchPollState,
  MatchScoreboard,
  PredictionBucket,
  PredictionRecord,
  ReactionKey,
  User,
  WicketType,
} from './types';

const DEFAULT_API_BASE_URL = 'https://krikbuzz-backend-mocha.vercel.app';

export const API_BASE_URL = (import.meta.env.VITE_API_URL || DEFAULT_API_BASE_URL).replace(/\/+$/, '');
export const REALTIME_BASE_URL = (import.meta.env.VITE_WS_URL || API_BASE_URL.replace(/^http/i, 'ws')).replace(/\/+$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly reason?: string;
  readonly retryAfterMs?: number;

  constructor(message: string, status: number, extra?: { reason?: string; retryAfterMs?: number }) {
    super(message);
    this.status = status;
    this.reason = extra?.reason;
    this.retryAfterMs = extra?.retryAfterMs;
  }
}

async function request<T>(
  path: string,
  opts?: { method?: string; body?: unknown; token?: string | null }
): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (opts?.token) {
    headers.Authorization = `Bearer ${opts.token}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: opts?.method ?? 'GET',
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      (data as { error?: string }).error || `Request failed (${res.status})`,
      res.status,
      {
        reason: (data as { reason?: string }).reason,
        retryAfterMs: (data as { retryAfterMs?: number }).retryAfterMs,
      }
    );
  }
  return data as T;
}

// Offline scorecard cache helpers (non-sensitive match data only, zero tokens/secrets)
const SCOREBOARD_CACHE_KEY = 'krikbuzz-offline-match-cache';

export function saveOfflineSnapshot(matchId: string, match: MatchInfo, scoreboard: MatchScoreboard): void {
  try {
    const raw = localStorage.getItem(SCOREBOARD_CACHE_KEY);
    const cache = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    cache[matchId] = { match, scoreboard, savedAt: new Date().toISOString() };
    localStorage.setItem(SCOREBOARD_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadOfflineSnapshot(matchId: string): { match: MatchInfo; scoreboard: MatchScoreboard; savedAt: string } | null {
  try {
    const raw = localStorage.getItem(SCOREBOARD_CACHE_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw) as Record<string, { match: MatchInfo; scoreboard: MatchScoreboard; savedAt: string }>;
    return cache[matchId] ?? null;
  } catch {
    return null;
  }
}

export const api = {
  health: () => request<{ status: string; pubsub: string }>('/api/health'),

  signup: (body: { email: string; password: string; name: string }) =>
    request<{ token: string; user: User }>('/api/auth/signup', { method: 'POST', body }),

  login: (body: { email: string; password: string }) =>
    request<{ token: string; user: User }>('/api/auth/login', { method: 'POST', body }),

  listMatches: () => request<{ matches: MatchInfo[] }>('/api/matches'),

  getMatch: (matchId: string) =>
    request<{
      match: MatchInfo;
      scoreboard: MatchScoreboard;
      summaries: InningsSummary[];
      simulatorRunning: boolean;
      onlineCount: number;
    }>(`/api/matches/${encodeURIComponent(matchId)}`),

  getBalls: (matchId: string, since = 0) =>
    request<{ balls: BallRecord[]; lastSeq: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`
    ),

  createPrediction: (
    matchId: string,
    body: { innings: 1 | 2; over: number; bucket: PredictionBucket },
    token: string
  ) =>
    request<{ prediction: PredictionRecord }>(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: 'POST',
      body,
      token,
    }),

  getMyPredictions: (matchId: string, token: string) =>
    request<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      { token }
    ),

  getLeaderboard: (matchId: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),

  getChat: (matchId: string) =>
    request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat`),

  sendChat: (matchId: string, text: string, token: string) =>
    request<{ message: ChatMessage; remainingInWindow: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      { method: 'POST', body: { text }, token }
    ),

  askMatch: (matchId: string, question: string) =>
    request<{ answer: string; grounded: boolean; lastSeq: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      { method: 'POST', body: { question } }
    ),

  simulate: (
    matchId: string,
    body: {
      action?: 'step' | 'start' | 'pause' | 'reset';
      runsOffBat?: number;
      extraType?: ExtraType;
      extraRuns?: number;
      isWicket?: boolean;
      wicketType?: WicketType;
    },
    token: string
  ) =>
    request<{ ball?: BallRecord; scoreboard?: MatchScoreboard; status?: string; simulatorRunning?: boolean }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      { method: 'POST', body, token }
    ),

  getPoll: (matchId: string) =>
    request<{ poll: MatchPollState }>(`/api/matches/${encodeURIComponent(matchId)}/poll`),

  votePoll: (matchId: string, optionId: string, voterId: string, token?: string | null) =>
    request<{ poll: MatchPollState; myVote: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/poll`,
      { method: 'POST', body: { optionId, voterId }, token }
    ),

  getReactions: (matchId: string) =>
    request<{ reactions: Record<ReactionKey, number> }>(
      `/api/matches/${encodeURIComponent(matchId)}/reactions`
    ),

  sendReaction: (matchId: string, reaction: ReactionKey) =>
    request<{ reactions: Record<ReactionKey, number> }>(
      `/api/matches/${encodeURIComponent(matchId)}/reactions`,
      { method: 'POST', body: { reaction } }
    ),
};
