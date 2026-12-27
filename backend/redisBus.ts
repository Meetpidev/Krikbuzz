import { EventEmitter } from 'events';
import net from 'net';
import tls from 'tls';

export type BusHandler = (channel: string, payload: string) => void;

export interface PubSubBus {
  readonly mode: 'redis' | 'memory';
  publish(channel: string, payload: string): Promise<void>;
  subscribe(channel: string, handler: BusHandler): Promise<void>;
  close(): Promise<void>;
}

/**
 * In-process EventEmitter bus (default single-instance mode).
 */
export class MemoryBus implements PubSubBus {
  readonly mode = 'memory' as const;
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  async publish(channel: string, payload: string): Promise<void> {
    this.emitter.emit(channel, payload);
  }

  async subscribe(channel: string, handler: BusHandler): Promise<void> {
    this.emitter.on(channel, (payload: string) => handler(channel, payload));
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners();
  }
}

/**
 * Minimal zero-dependency Redis RESP pub/sub client for scaling the WS hub
 * across 2+ backend instances when REDIS_URL is configured.
 */
function encodeRespCommand(args: string[]): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    out += `$${Buffer.byteLength(arg, 'utf8')}\r\n${arg}\r\n`;
  }
  return out;
}

class RedisBus implements PubSubBus {
  readonly mode = 'redis' as const;
  private pubSocket: net.Socket | tls.TLSSocket | null = null;
  private subSocket: net.Socket | tls.TLSSocket | null = null;
  private readonly handlers = new Map<string, Set<BusHandler>>();
  private buffer = '';
  private readonly url: URL;
  private fallback = new MemoryBus();
  private connected = false;

  constructor(redisUrl: string) {
    this.url = new URL(redisUrl);
  }

  private createSocket(): net.Socket | tls.TLSSocket {
    const port = Number(this.url.port) || 6379;
    const host = this.url.hostname;
    if (this.url.protocol === 'rediss:') {
      return tls.connect({ host, port, servername: host });
    }
    return net.createConnection({ host, port });
  }

  private sendAuth(socket: net.Socket | tls.TLSSocket): void {
    const password = decodeURIComponent(this.url.password || '');
    const username = decodeURIComponent(this.url.username || '');
    if (password && username) {
      socket.write(encodeRespCommand(['AUTH', username, password]));
    } else if (password) {
      socket.write(encodeRespCommand(['AUTH', password]));
    }
  }

  async connect(): Promise<boolean> {
    try {
      this.pubSocket = this.createSocket();
      this.subSocket = this.createSocket();
      this.sendAuth(this.pubSocket);
      this.sendAuth(this.subSocket);

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Redis connect timeout')), 2500);
        this.pubSocket?.once('connect', () => {
          clearTimeout(timer);
          resolve();
        });
        this.pubSocket?.once('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });

      this.subSocket.on('data', (chunk) => this.handleSubData(chunk.toString('utf8')));
      this.subSocket.on('error', (err) => console.warn('[redisBus] sub error:', err.message));
      this.pubSocket.on('error', (err) => console.warn('[redisBus] pub error:', err.message));
      this.connected = true;
      return true;
    } catch (err) {
      console.warn('[redisBus] Falling back to in-memory bus:', err instanceof Error ? err.message : err);
      await this.close();
      return false;
    }
  }

  private handleSubData(chunk: string): void {
    this.buffer += chunk;
    // Parse simple RESP array messages: *3\r\n$7\r\nmessage\r\n$<len>\r\n<channel>\r\n$<len>\r\n<payload>\r\n
    while (this.buffer.includes('\r\n')) {
      if (!this.buffer.startsWith('*')) {
        const idx = this.buffer.indexOf('\r\n');
        this.buffer = this.buffer.slice(idx + 2);
        continue;
      }
      const lines = this.buffer.split('\r\n');
      if (lines.length < 7) break;
      const count = Number(lines[0].slice(1));
      if (count !== 3 || lines[2] !== 'message') {
        const idx = this.buffer.indexOf('\r\n', 1);
        this.buffer = idx >= 0 ? this.buffer.slice(idx + 2) : '';
        continue;
      }
      const channel = lines[4];
      const payloadLen = Number(lines[5].slice(1));
      const payloadStart =
        lines.slice(0, 6).join('\r\n').length + 2;
      if (this.buffer.length < payloadStart + payloadLen + 2) {
        break;
      }
      const payload = this.buffer.slice(payloadStart, payloadStart + payloadLen);
      this.buffer = this.buffer.slice(payloadStart + payloadLen + 2);
      const set = this.handlers.get(channel);
      if (set) {
        for (const handler of set) {
          handler(channel, payload);
        }
      }
    }
  }

  async publish(channel: string, payload: string): Promise<void> {
    if (!this.connected || !this.pubSocket) {
      return this.fallback.publish(channel, payload);
    }
    this.pubSocket.write(encodeRespCommand(['PUBLISH', channel, payload]));
  }

  async subscribe(channel: string, handler: BusHandler): Promise<void> {
    if (!this.connected || !this.subSocket) {
      return this.fallback.subscribe(channel, handler);
    }
    let set = this.handlers.get(channel);
    if (!set) {
      set = new Set();
      this.handlers.set(channel, set);
      this.subSocket.write(encodeRespCommand(['SUBSCRIBE', channel]));
    }
    set.add(handler);
  }

  async close(): Promise<void> {
    this.connected = false;
    this.pubSocket?.destroy();
    this.subSocket?.destroy();
    this.pubSocket = null;
    this.subSocket = null;
    await this.fallback.close();
  }
}

export async function createPubSubBus(redisUrl = process.env.REDIS_URL): Promise<PubSubBus> {
  if (redisUrl && (redisUrl.startsWith('redis://') || redisUrl.startsWith('rediss://'))) {
    const redis = new RedisBus(redisUrl);
    const ok = await redis.connect();
    if (ok) {
      console.log('[pubsub] Connected to Redis pub/sub for multi-instance WS scaling.');
      return redis;
    }
  }
  return new MemoryBus();
}
