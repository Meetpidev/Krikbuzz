import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  BallRecord,
  ChatMessageRecord,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchPollState,
  MatchRecord,
  PersistedDatabase,
  PredictionBucket,
  PredictionRecord,
  ReactionKey,
  UserRecord,
  UserRole,
} from './types.ts';
import { getBucketForRuns, scorePrediction } from './cricket.ts';

function createSeedMatches(): MatchRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'demo',
      title: 'India vs Australia',
      series: '1st T20I · Bilateral Series',
      venue: 'Wankhede Stadium, Mumbai',
      format: 'T20 (6-over live loop)',
      maxOvers: 6,
      status: 'live',
      toss: 'India won the toss and elected to bat first',
      nextSeq: 1,
      currentLoop: 1,
      startedAt: now,
      updatedAt: now,
      teams: [
        {
          code: 'IND',
          name: 'India',
          shortName: 'India',
          accentColor: '#1E40AF',
          players: [
            'Rohit Sharma',
            'Yashasvi Jaiswal',
            'Suryakumar Yadav',
            'Hardik Pandya',
            'Rishabh Pant',
            'Rinku Singh',
            'Axar Patel',
            'Ravindra Jadeja',
            'Kuldeep Yadav',
            'Jasprit Bumrah',
            'Arshdeep Singh',
          ],
          bowlers: ['Jasprit Bumrah', 'Arshdeep Singh', 'Hardik Pandya', 'Axar Patel', 'Kuldeep Yadav'],
        },
        {
          code: 'AUS',
          name: 'Australia',
          shortName: 'Australia',
          accentColor: '#CA8A04',
          players: [
            'Travis Head',
            'Mitchell Marsh',
            'Glenn Maxwell',
            'Marcus Stoinis',
            'Josh Inglis',
            'Tim David',
            'Matthew Wade',
            'Pat Cummins',
            'Mitchell Starc',
            'Adam Zampa',
            'Josh Hazlewood',
          ],
          bowlers: ['Mitchell Starc', 'Pat Cummins', 'Josh Hazlewood', 'Adam Zampa', 'Glenn Maxwell'],
        },
      ],
    },
    {
      id: 'rcb-csk-t20',
      title: 'Bengaluru vs Chennai',
      series: 'Premier T20 · Night Classic',
      venue: 'M. Chinnaswamy Stadium',
      format: 'T20 (6-over live)',
      maxOvers: 6,
      status: 'live',
      toss: 'Bengaluru won the toss and elected to bat first',
      nextSeq: 1,
      currentLoop: 1,
      startedAt: now,
      updatedAt: now,
      teams: [
        {
          code: 'BLR',
          name: 'Royal Bengaluru',
          shortName: 'Bengaluru',
          accentColor: '#B91C1C',
          players: [
            'Virat Kohli',
            'Faf du Plessis',
            'Rajat Patidar',
            'Glenn Maxwell',
            'Dinesh Karthik',
            'Cameron Green',
            'Krunal Pandya',
            'Mohammed Siraj',
            'Yash Dayal',
            'Lockie Ferguson',
            'Karn Sharma',
          ],
          bowlers: ['Mohammed Siraj', 'Lockie Ferguson', 'Yash Dayal', 'Krunal Pandya', 'Karn Sharma'],
        },
        {
          code: 'CHE',
          name: 'Super Chennai',
          shortName: 'Chennai',
          accentColor: '#B45309',
          players: [
            'Ruturaj Gaikwad',
            'Rachin Ravindra',
            'Ajinkya Rahane',
            'Shivam Dube',
            'MS Dhoni',
            'Ravindra Jadeja',
            'Moeen Ali',
            'Shardul Thakur',
            'Deepak Chahar',
            'Matheesha Pathirana',
            'Maheesh Theekshana',
          ],
          bowlers: ['Deepak Chahar', 'Matheesha Pathirana', 'Ravindra Jadeja', 'Maheesh Theekshana', 'Shardul Thakur'],
        },
      ],
    },
  ];
}

export class KrikbuzzStore {
  private readonly persistPath: string | null;
  private data: PersistedDatabase;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(options?: { persistPath?: string | null }) {
    if (options && 'persistPath' in options) {
      this.persistPath = options.persistPath ?? null;
    } else {
      const dataDir = path.resolve(process.cwd(), '.data');
      this.persistPath = path.join(dataDir, 'krikbuzz-db.json');
    }
    this.data = this.load();
  }

  private load(): PersistedDatabase {
    if (this.persistPath && fs.existsSync(this.persistPath)) {
      try {
        const raw = fs.readFileSync(this.persistPath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedDatabase>;
        const matches = Array.isArray(parsed.matches) && parsed.matches.length > 0
          ? parsed.matches
          : createSeedMatches();
        // Ensure demo match always exists
        if (!matches.some((m) => m.id === 'demo')) {
          matches.unshift(createSeedMatches()[0]);
        }
        return {
          users: Array.isArray(parsed.users) ? parsed.users : [],
          matches,
          balls: Array.isArray(parsed.balls) ? parsed.balls : [],
          predictions: Array.isArray(parsed.predictions) ? parsed.predictions : [],
          chatMessages: Array.isArray(parsed.chatMessages) ? parsed.chatMessages : [],
          inningsSummaries: Array.isArray(parsed.inningsSummaries) ? parsed.inningsSummaries : [],
          polls: parsed.polls && typeof parsed.polls === 'object' ? parsed.polls : {},
          reactions: parsed.reactions && typeof parsed.reactions === 'object' ? parsed.reactions : {},
        };
      } catch (err) {
        console.warn('[store] Failed to parse existing store, initializing fresh state:', err);
      }
    }
    return {
      users: [],
      matches: createSeedMatches(),
      balls: [],
      predictions: [],
      chatMessages: [],
      inningsSummaries: [],
      polls: {},
      reactions: {},
    };
  }

  private scheduleSave(): void {
    if (!this.persistPath) return;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushSync();
    }, 150);
  }

  flushSync(): void {
    if (!this.persistPath) return;
    try {
      const dir = path.dirname(this.persistPath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.persistPath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.data), 'utf8');
      fs.renameSync(tmpPath, this.persistPath);
    } catch (err) {
      console.error('[store] Failed to persist database:', err);
    }
  }

  // --- Users ---
  findUserByEmail(email: string): UserRecord | undefined {
    const normalized = email.trim().toLowerCase();
    return this.data.users.find((u) => u.email.toLowerCase() === normalized);
  }

  findUserById(id: string): UserRecord | undefined {
    return this.data.users.find((u) => u.id === id);
  }

  hasAdminUser(): boolean {
    return this.data.users.some((u) => u.role === 'admin');
  }

  createUser(input: { email: string; name: string; passwordHash: string; role?: UserRole }): UserRecord {
    const normalized = input.email.trim().toLowerCase();
    if (this.findUserByEmail(normalized)) {
      throw new Error('USER_EXISTS');
    }
    const user: UserRecord = {
      id: `usr_${crypto.randomUUID().slice(0, 12)}`,
      email: normalized,
      name: input.name.trim(),
      passwordHash: input.passwordHash,
      role: input.role ?? 'fan',
      createdAt: new Date().toISOString(),
    };
    this.data.users.push(user);
    this.scheduleSave();
    return user;
  }

  updateUserRole(id: string, role: UserRole): UserRecord | null {
    const user = this.data.users.find((u) => u.id === id);
    if (!user) return null;
    user.role = role;
    this.scheduleSave();
    return user;
  }

  // --- Matches ---
  listMatches(): MatchRecord[] {
    return this.data.matches.map((m) => ({ ...m }));
  }

  getMatch(id: string): MatchRecord | undefined {
    return this.data.matches.find((m) => m.id === id);
  }

  updateMatchStatus(id: string, status: MatchRecord['status']): void {
    const match = this.data.matches.find((m) => m.id === id);
    if (!match) return;
    match.status = status;
    match.updatedAt = new Date().toISOString();
    this.scheduleSave();
  }

  startNextLoop(matchId: string): MatchRecord | null {
    const match = this.data.matches.find((m) => m.id === matchId);
    if (!match) return null;
    match.currentLoop += 1;
    match.status = 'live';
    match.updatedAt = new Date().toISOString();
    // Retain last 2 loops of balls for catch-up without unbounded growth
    const minLoopToKeep = match.currentLoop - 2;
    this.data.balls = this.data.balls.filter((b) => b.matchId !== matchId || b.loopNumber >= minLoopToKeep);
    this.scheduleSave();
    return match;
  }

  // --- Balls ---
  allocateSeq(matchId: string): number {
    const match = this.data.matches.find((m) => m.id === matchId);
    if (!match) throw new Error('MATCH_NOT_FOUND');
    const seq = match.nextSeq;
    match.nextSeq += 1;
    match.updatedAt = new Date().toISOString();
    return seq;
  }

  addBall(ball: BallRecord): BallRecord {
    this.data.balls.push(ball);
    this.scheduleSave();
    return ball;
  }

  updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string | null,
    status: BallRecord['commentaryStatus']
  ): BallRecord | null {
    const ball = this.data.balls.find((b) => b.matchId === matchId && b.seq === seq);
    if (!ball) return null;
    ball.commentary = commentary;
    ball.commentaryStatus = status;
    this.scheduleSave();
    return ball;
  }

  getBalls(matchId: string, opts?: { since?: number; loopNumber?: number }): BallRecord[] {
    const since = opts?.since ?? 0;
    return this.data.balls
      .filter((b) => {
        if (b.matchId !== matchId) return false;
        if (b.seq <= since) return false;
        if (opts?.loopNumber !== undefined && b.loopNumber !== opts.loopNumber) return false;
        return true;
      })
      .sort((a, b) => a.seq - b.seq);
  }

  getCurrentLoopBalls(matchId: string): BallRecord[] {
    const match = this.getMatch(matchId);
    if (!match) return [];
    return this.data.balls
      .filter((b) => b.matchId === matchId && b.loopNumber === match.currentLoop)
      .sort((a, b) => a.seq - b.seq);
  }

  // --- Predictions ---
  hasOverStarted(matchId: string, loopNumber: number, innings: 1 | 2, over: number): boolean {
    const match = this.getMatch(matchId);
    if (!match) return true;
    const loopBalls = this.data.balls.filter((b) => b.matchId === matchId && b.loopNumber === loopNumber);
    const hasBallInOver = loopBalls.some((b) => b.innings === innings && b.over === over);
    if (hasBallInOver) return true;
    // Also locked if match already passed into a later innings or over
    if (innings === 1 && loopBalls.some((b) => b.innings === 2)) return true;
    const maxStartedOverInInnings = loopBalls
      .filter((b) => b.innings === innings)
      .reduce((max, b) => Math.max(max, b.over), 0);
    return over <= maxStartedOverInInnings;
  }

  createPrediction(input: {
    matchId: string;
    loopNumber: number;
    userId: string;
    userName: string;
    innings: 1 | 2;
    over: number;
    bucket: PredictionBucket;
  }): PredictionRecord {
    const duplicate = this.data.predictions.find(
      (p) =>
        p.matchId === input.matchId &&
        p.loopNumber === input.loopNumber &&
        p.userId === input.userId &&
        p.innings === input.innings &&
        p.over === input.over
    );
    if (duplicate) {
      throw new Error('DUPLICATE_PREDICTION');
    }
    const record: PredictionRecord = {
      id: `pred_${crypto.randomUUID().slice(0, 12)}`,
      matchId: input.matchId,
      loopNumber: input.loopNumber,
      userId: input.userId,
      userName: input.userName,
      innings: input.innings,
      over: input.over,
      bucket: input.bucket,
      status: 'open',
      actualRuns: null,
      actualBucket: null,
      points: null,
      outcome: null,
      createdAt: new Date().toISOString(),
      scoredAt: null,
    };
    this.data.predictions.push(record);
    this.scheduleSave();
    return record;
  }

  getUserPredictions(matchId: string, userId: string): PredictionRecord[] {
    return this.data.predictions
      .filter((p) => p.matchId === matchId && p.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  scoreCompletedOver(matchId: string, loopNumber: number, innings: 1 | 2, over: number, actualRuns: number): PredictionRecord[] {
    const actualBucket = getBucketForRuns(actualRuns);
    const scored: PredictionRecord[] = [];
    const now = new Date().toISOString();

    for (const pred of this.data.predictions) {
      if (
        pred.matchId === matchId &&
        pred.loopNumber === loopNumber &&
        pred.innings === innings &&
        pred.over === over &&
        pred.status === 'open'
      ) {
        const result = scorePrediction(pred.bucket, actualBucket);
        pred.status = 'scored';
        pred.actualRuns = actualRuns;
        pred.actualBucket = actualBucket;
        pred.points = result.points;
        pred.outcome = result.outcome;
        pred.scoredAt = now;
        scored.push({ ...pred });
      }
    }

    if (scored.length > 0) {
      this.scheduleSave();
    }
    return scored;
  }

  getLeaderboard(matchId: string): LeaderboardEntry[] {
    const statsMap = new Map<string, Omit<LeaderboardEntry, 'rank'>>();

    for (const pred of this.data.predictions) {
      if (pred.matchId !== matchId) continue;
      let entry = statsMap.get(pred.userId);
      if (!entry) {
        entry = {
          userId: pred.userId,
          name: pred.userName,
          points: 0,
          exactHits: 0,
          adjacentHits: 0,
          misses: 0,
          totalPredictions: 0,
          pendingPredictions: 0,
        };
        statsMap.set(pred.userId, entry);
      }
      entry.totalPredictions += 1;
      if (pred.status === 'open') {
        entry.pendingPredictions += 1;
      } else {
        entry.points += pred.points ?? 0;
        if (pred.outcome === 'exact') entry.exactHits += 1;
        else if (pred.outcome === 'adjacent') entry.adjacentHits += 1;
        else entry.misses += 1;
      }
    }

    return Array.from(statsMap.values())
      .sort((a, b) => b.points - a.points || b.exactHits - a.exactHits || a.name.localeCompare(b.name))
      .map((entry, idx) => ({ ...entry, rank: idx + 1 }));
  }

  // --- Chat ---
  addChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    userRole: UserRole;
    text: string;
  }): ChatMessageRecord {
    const msg: ChatMessageRecord = {
      id: `chat_${crypto.randomUUID().slice(0, 12)}`,
      matchId: input.matchId,
      userId: input.userId,
      userName: input.userName,
      userRole: input.userRole,
      text: input.text,
      createdAt: new Date().toISOString(),
    };
    this.data.chatMessages.push(msg);
    // Keep last 200 messages per match
    const matchMsgs = this.data.chatMessages.filter((c) => c.matchId === input.matchId);
    if (matchMsgs.length > 200) {
      const idsToDrop = new Set(matchMsgs.slice(0, matchMsgs.length - 200).map((c) => c.id));
      this.data.chatMessages = this.data.chatMessages.filter((c) => !idsToDrop.has(c.id));
    }
    this.scheduleSave();
    return msg;
  }

  getChatMessages(matchId: string, limit = 60): ChatMessageRecord[] {
    return this.data.chatMessages
      .filter((c) => c.matchId === matchId)
      .slice(-limit);
  }

  // --- Innings Summaries ---
  saveInningsSummary(summary: InningsSummaryRecord): InningsSummaryRecord {
    const existingIdx = this.data.inningsSummaries.findIndex(
      (s) => s.matchId === summary.matchId && s.loopNumber === summary.loopNumber && s.innings === summary.innings
    );
    if (existingIdx >= 0) {
      this.data.inningsSummaries[existingIdx] = summary;
    } else {
      this.data.inningsSummaries.push(summary);
    }
    this.scheduleSave();
    return summary;
  }

  getInningsSummaries(matchId: string, loopNumber?: number): InningsSummaryRecord[] {
    return this.data.inningsSummaries
      .filter((s) => s.matchId === matchId && (loopNumber === undefined || s.loopNumber === loopNumber))
      .sort((a, b) => a.innings - b.innings);
  }

  // --- Match Fan Poll ---
  getMatchPoll(matchId: string): MatchPollState | null {
    const match = this.getMatch(matchId);
    if (!match) return null;
    if (!this.data.polls) this.data.polls = {};
    const entry = this.data.polls[matchId] ?? { votesByClient: {} };
    const counts: Record<string, number> = {
      [match.teams[0].code]: 0,
      [match.teams[1].code]: 0,
      TIE: 0,
    };
    for (const choice of Object.values(entry.votesByClient)) {
      if (choice in counts) {
        counts[choice] += 1;
      }
    }
    const options = [
      { id: match.teams[0].code, label: match.teams[0].shortName, votes: counts[match.teams[0].code] },
      { id: match.teams[1].code, label: match.teams[1].shortName, votes: counts[match.teams[1].code] },
      { id: 'TIE', label: 'Close Finish / Tie', votes: counts.TIE },
    ];
    const totalVotes = options.reduce((sum, opt) => sum + opt.votes, 0);
    return {
      question: `Who wins ${match.title}?`,
      options,
      totalVotes,
    };
  }

  castPollVote(matchId: string, voterKey: string, optionId: string): MatchPollState | null {
    const match = this.getMatch(matchId);
    if (!match) return null;
    const validChoices = new Set([match.teams[0].code, match.teams[1].code, 'TIE']);
    if (!validChoices.has(optionId)) {
      throw new Error('INVALID_POLL_OPTION');
    }
    if (!this.data.polls) this.data.polls = {};
    if (!this.data.polls[matchId]) {
      this.data.polls[matchId] = { votesByClient: {} };
    }
    this.data.polls[matchId].votesByClient[voterKey] = optionId;
    this.scheduleSave();
    return this.getMatchPoll(matchId);
  }

  // --- Crowd Reactions ---
  getReactions(matchId: string): Record<ReactionKey, number> {
    if (!this.data.reactions) this.data.reactions = {};
    return {
      fire: this.data.reactions[matchId]?.fire ?? 0,
      clap: this.data.reactions[matchId]?.clap ?? 0,
      wicket: this.data.reactions[matchId]?.wicket ?? 0,
      tense: this.data.reactions[matchId]?.tense ?? 0,
    };
  }

  addReaction(matchId: string, reaction: ReactionKey): Record<ReactionKey, number> {
    if (!this.data.reactions) this.data.reactions = {};
    if (!this.data.reactions[matchId]) {
      this.data.reactions[matchId] = { fire: 0, clap: 0, wicket: 0, tense: 0 };
    }
    this.data.reactions[matchId][reaction] += 1;
    this.scheduleSave();
    return this.getReactions(matchId);
  }
}
