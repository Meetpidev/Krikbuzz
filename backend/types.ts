export type UserRole = 'fan' | 'admin';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export type ExtraType = 'WD' | 'NB' | 'B' | 'LB' | null;
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'run_out' | 'stumped' | null;
export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface TeamInfo {
  code: string;
  name: string;
  shortName: string;
  accentColor: string;
  players: string[];
  bowlers: string[];
}

export interface MatchRecord {
  id: string;
  title: string;
  series: string;
  venue: string;
  format: string;
  maxOvers: number;
  status: 'live' | 'innings_break' | 'completed';
  teams: [TeamInfo, TeamInfo];
  toss: string;
  nextSeq: number;
  currentLoop: number;
  startedAt: string;
  updatedAt: string;
}

export interface BallRecord {
  id: string;
  matchId: string;
  seq: number;
  loopNumber: number;
  innings: 1 | 2;
  over: number; // 1-indexed over number (1..maxOvers)
  ballInOver: number; // 1-6 for legal balls; 0 or current legal count for extras
  legalBallIndex: number; // total legal balls in this innings after this delivery
  batter: string;
  nonStriker: string;
  bowler: string;
  runsOffBat: number;
  extraRuns: number;
  totalRuns: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: WicketType;
  dismissedBatter: string | null;
  fielder: string | null;
  commentary: string | null;
  commentaryStatus: 'pending' | 'ready' | 'error';
  createdAt: string;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string;
  isOnStrike: boolean;
  atCrease: boolean;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
  isCurrent: boolean;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  overs: string;
  batter: string;
  dismissal: string;
  seq: number;
}

export interface OverBreakdown {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  bucket: PredictionBucket;
  balls: Array<{
    seq: number;
    label: string;
    totalRuns: number;
    isWicket: boolean;
    isFour: boolean;
    isSix: boolean;
    isExtra: boolean;
  }>;
}

export interface InningsScoreboard {
  innings: 1 | 2;
  battingTeam: TeamInfo;
  bowlingTeam: TeamInfo;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  batters: BatterStats[];
  bowlers: BowlerStats[];
  fallOfWickets: FallOfWicket[];
  overBreakdowns: OverBreakdown[];
  recentBalls: BallRecord[];
  isCompleted: boolean;
  target: number | null;
  requiredRuns: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  striker: string;
  nonStriker: string;
  currentBowler: string;
  currentOver: number;
  currentOverBalls: OverBreakdown['balls'];
  nextOpenOver: number | null;
}

export interface MatchScoreboard {
  matchId: string;
  loopNumber: number;
  status: 'live' | 'innings_break' | 'completed';
  activeInnings: 1 | 2;
  lastSeq: number;
  resultText: string | null;
  innings: InningsScoreboard[];
  topScorer: { name: string; runs: number; balls: number; teamCode: string; innings: 1 | 2 } | null;
  topWicketTaker: { name: string; wickets: number; runsConceded: number; teamCode: string; innings: 1 | 2 } | null;
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  loopNumber: number;
  userId: string;
  userName: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: 'open' | 'scored';
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  outcome: 'exact' | 'adjacent' | 'miss' | null;
  createdAt: string;
  scoredAt: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  adjacentHits: number;
  misses: number;
  totalPredictions: number;
  pendingPredictions: number;
}

export interface ChatMessageRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: string;
}

export interface InningsSummaryRecord {
  id: string;
  matchId: string;
  loopNumber: number;
  innings: 1 | 2;
  battingTeamCode: string;
  scoreLine: string;
  headline: string;
  highlights: string[];
  generatedAt: string;
}

export type ReactionKey = 'fire' | 'clap' | 'wicket' | 'tense';

export interface MatchPollState {
  question: string;
  options: Array<{ id: string; label: string; votes: number }>;
  totalVotes: number;
}

export interface PersistedDatabase {
  users: UserRecord[];
  matches: MatchRecord[];
  balls: BallRecord[];
  predictions: PredictionRecord[];
  chatMessages: ChatMessageRecord[];
  inningsSummaries: InningsSummaryRecord[];
  polls?: Record<string, { votesByClient: Record<string, string> }>;
  reactions?: Record<string, Record<ReactionKey, number>>;
}
