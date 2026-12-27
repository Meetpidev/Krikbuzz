import type { IncomingMessage, Server as HttpServer } from 'http';
import type { Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import { computeMatchScoreboard } from './cricket.ts';
import { PubSubBus } from './redisBus.ts';
import { KrikbuzzStore } from './store.ts';
import {
  BallRecord,
  ChatMessageRecord,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchPollState,
  MatchScoreboard,
  ReactionKey,
} from './types.ts';

interface ClientMeta {
  ws: WebSocket;
  matchId: string;
  lastSentSeq: number;
  isAlive: boolean;
}

export type WsEnvelope =
  | {
      type: 'snapshot';
      matchId: string;
      scoreboard: MatchScoreboard;
      lastSeq: number;
      recentChat: ChatMessageRecord[];
      summaries: InningsSummaryRecord[];
      onlineCount: number;
    }
  | {
      type: 'ball';
      matchId: string;
      seq: number;
      ball: BallRecord;
      scoreboard: MatchScoreboard;
    }
  | {
      type: 'commentary';
      matchId: string;
      seq: number;
      commentary: string;
    }
  | {
      type: 'chat';
      matchId: string;
      message: ChatMessageRecord;
    }
  | {
      type: 'leaderboard_update';
      matchId: string;
      innings: 1 | 2;
      over: number;
      actualRuns: number;
      leaderboard: LeaderboardEntry[];
    }
  | {
      type: 'innings_summary';
      matchId: string;
      summary: InningsSummaryRecord;
    }
  | {
      type: 'match_loop';
      matchId: string;
      loopNumber: number;
      scoreboard: MatchScoreboard;
    }
  | {
      type: 'presence';
      matchId: string;
      onlineCount: number;
    }
  | {
      type: 'poll_update';
      matchId: string;
      poll: MatchPollState;
    }
  | {
      type: 'reaction_update';
      matchId: string;
      reactions: Record<ReactionKey, number>;
      latest: ReactionKey;
    };

const BUS_CHANNEL = 'krikbuzz:ws:events';

export class MatchWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly clients = new Set<ClientMeta>();
  private readonly store: KrikbuzzStore;
  private readonly bus: PubSubBus;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private boundUpgrade: ((req: IncomingMessage, socket: Duplex, head: Buffer) => void) | null = null;
  private server: HttpServer | null = null;

  constructor(store: KrikbuzzStore, bus: PubSubBus) {
    this.store = store;
    this.bus = bus;
    this.wss = new WebSocketServer({ noServer: true });
    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));
  }

  async init(server: HttpServer): Promise<void> {
    this.server = server;
    await this.bus.subscribe(BUS_CHANNEL, (_channel, rawPayload) => {
      try {
        const event = JSON.parse(rawPayload) as WsEnvelope;
        this.deliverLocal(event);
      } catch (err) {
        console.warn('[wsHub] Bad pubsub payload:', err);
      }
    });

    this.boundUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      try {
        const url = new URL(req.url || '/', 'http://localhost');
        const routedFromVercel = url.pathname === '/api/index' && url.searchParams.get('route') === 'ws';
        if (url.pathname !== '/ws' && !routedFromVercel) {
          return;
        }
        this.wss.handleUpgrade(req, socket, head, (ws) => {
          this.wss.emit('connection', ws, req);
        });
      } catch {
        socket.destroy();
      }
    };
    server.on('upgrade', this.boundUpgrade);

    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients) {
        if (!client.isAlive) {
          client.ws.terminate();
          this.clients.delete(client);
          continue;
        }
        client.isAlive = false;
        client.ws.ping();
      }
    }, 25_000);
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    const url = new URL(req.url || '/', 'http://localhost');
    const matchId = (url.searchParams.get('matchId') || 'demo').trim();
    const rawSince = url.searchParams.get('since');
    const parsedSince = rawSince !== null ? Number.parseInt(rawSince, 10) : 0;
    const since = Number.isFinite(parsedSince) && parsedSince >= 0 ? parsedSince : 0;

    const match = this.store.getMatch(matchId);
    if (!match) {
      ws.send(JSON.stringify({ type: 'error', error: `Match "${matchId}" not found.` }));
      ws.close(1008, 'Match not found');
      return;
    }

    const meta: ClientMeta = {
      ws,
      matchId,
      lastSentSeq: since,
      isAlive: true,
    };
    this.clients.add(meta);

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('message', (data) => {
      try {
        const parsed = JSON.parse(data.toString('utf8')) as { type?: string };
        if (parsed.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', () => {
      this.clients.delete(meta);
      this.broadcastPresence(matchId);
    });

    ws.on('error', () => {
      this.clients.delete(meta);
    });

    // 1. Replay every missed ball strictly after `since` IN ORDER before live events
    const missedBalls = this.store.getBalls(matchId, { since });
    const allLoopBalls = this.store.getCurrentLoopBalls(matchId);
    const scoreboard = computeMatchScoreboard(match, allLoopBalls);

    // Send missed balls first so a reconnecting test client reading `{type:"ball", seq}` gets every missed ball immediately in order
    for (const ball of missedBalls) {
      if (ws.readyState === WebSocket.OPEN) {
        const msg: WsEnvelope = {
          type: 'ball',
          matchId,
          seq: ball.seq,
          ball,
          scoreboard,
        };
        ws.send(JSON.stringify(msg));
        meta.lastSentSeq = Math.max(meta.lastSentSeq, ball.seq);
      }
    }

    // Send current match snapshot for immediate UI hydration
    if (ws.readyState === WebSocket.OPEN) {
      const snapshot: WsEnvelope = {
        type: 'snapshot',
        matchId,
        scoreboard,
        lastSeq: scoreboard.lastSeq,
        recentChat: this.store.getChatMessages(matchId, 50),
        summaries: this.store.getInningsSummaries(matchId, match.currentLoop),
        onlineCount: this.getOnlineCount(matchId),
      };
      ws.send(JSON.stringify(snapshot));
    }

    this.broadcastPresence(matchId);
  }

  getOnlineCount(matchId: string): number {
    let count = 0;
    for (const client of this.clients) {
      if (client.matchId === matchId && client.ws.readyState === WebSocket.OPEN) {
        count += 1;
      }
    }
    return count;
  }

  private broadcastPresence(matchId: string): void {
    const onlineCount = this.getOnlineCount(matchId);
    const payload: WsEnvelope = { type: 'presence', matchId, onlineCount };
    const serialized = JSON.stringify(payload);
    for (const client of this.clients) {
      if (client.matchId === matchId && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  }

  async broadcast(event: WsEnvelope): Promise<void> {
    await this.bus.publish(BUS_CHANNEL, JSON.stringify(event));
  }

  private deliverLocal(event: WsEnvelope): void {
    const serialized = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.matchId !== event.matchId || client.ws.readyState !== WebSocket.OPEN) {
        continue;
      }
      if (event.type === 'ball') {
        // Strict idempotency guard: never re-send a ball already delivered during catch-up
        if (event.seq <= client.lastSentSeq) {
          continue;
        }
        client.lastSentSeq = event.seq;
      }
      client.ws.send(serialized);
    }
  }

  async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.server && this.boundUpgrade) {
      this.server.off('upgrade', this.boundUpgrade);
      this.boundUpgrade = null;
    }
    for (const client of this.clients) {
      client.ws.close(1001, 'Server shutting down');
    }
    this.clients.clear();
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }
}
