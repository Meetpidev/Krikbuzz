import {
  BallRecord,
  BatterStats,
  BowlerStats,
  ExtraType,
  FallOfWicket,
  InningsScoreboard,
  MatchRecord,
  MatchScoreboard,
  OverBreakdown,
  PredictionBucket,
  TeamInfo,
} from './types.ts';

export const BUCKET_ORDER: PredictionBucket[] = ['0-5', '6-10', '11+'];

export function isLegalDelivery(extraType: ExtraType): boolean {
  return extraType !== 'WD' && extraType !== 'NB';
}

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInCurrentOver = safeBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function getBucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(
  predicted: PredictionBucket,
  actual: PredictionBucket
): { points: 10 | 3 | 0; outcome: 'exact' | 'adjacent' | 'miss' } {
  const pIdx = BUCKET_ORDER.indexOf(predicted);
  const aIdx = BUCKET_ORDER.indexOf(actual);
  if (pIdx === -1 || aIdx === -1) {
    return { points: 0, outcome: 'miss' };
  }
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return { points: 10, outcome: 'exact' };
  if (diff === 1) return { points: 3, outcome: 'adjacent' };
  return { points: 0, outcome: 'miss' };
}

export function formatBallBadge(ball: Pick<BallRecord, 'runsOffBat' | 'extraRuns' | 'totalRuns' | 'extraType' | 'isWicket'>): string {
  if (ball.isWicket) {
    if (ball.extraType === 'NB') return 'NB+W';
    if (ball.extraType === 'WD') return 'WD+W';
    return 'W';
  }
  if (ball.extraType === 'WD') {
    return ball.extraRuns > 1 ? `${ball.extraRuns}WD` : 'WD';
  }
  if (ball.extraType === 'NB') {
    return ball.runsOffBat > 0 ? `${ball.runsOffBat}NB` : 'NB';
  }
  if (ball.extraType === 'LB') return `${ball.extraRuns}LB`;
  if (ball.extraType === 'B') return `${ball.extraRuns}B`;
  return String(ball.runsOffBat);
}

function formatDismissal(ball: BallRecord): string {
  const fielder = ball.fielder ? `${ball.fielder} ` : '';
  switch (ball.wicketType) {
    case 'bowled':
      return `b ${ball.bowler}`;
    case 'caught':
      return `c ${fielder}b ${ball.bowler}`.replace(/\s+/g, ' ').trim();
    case 'lbw':
      return `lbw b ${ball.bowler}`;
    case 'stumped':
      return `st ${fielder}b ${ball.bowler}`.replace(/\s+/g, ' ').trim();
    case 'run_out':
      return fielder ? `run out (${ball.fielder})` : 'run out';
    default:
      return `b ${ball.bowler}`;
  }
}

export function getNextBowler(bowlingTeam: TeamInfo, overNumber: number): string {
  const bowlers = bowlingTeam.bowlers.length > 0 ? bowlingTeam.bowlers : bowlingTeam.players;
  return bowlers[(overNumber - 1) % bowlers.length];
}

export function computeInningsScoreboard(
  match: MatchRecord,
  inningsNumber: 1 | 2,
  allLoopBalls: BallRecord[],
  target: number | null
): InningsScoreboard {
  const battingTeam = inningsNumber === 1 ? match.teams[0] : match.teams[1];
  const bowlingTeam = inningsNumber === 1 ? match.teams[1] : match.teams[0];
  const balls = allLoopBalls
    .filter((b) => b.innings === inningsNumber)
    .sort((a, b) => a.seq - b.seq);

  const batterMap = new Map<string, BatterStats>();
  const ensureBatter = (name: string): BatterStats => {
    let existing = batterMap.get(name);
    if (!existing) {
      existing = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: 'not out',
        isOnStrike: false,
        atCrease: false,
      };
      batterMap.set(name, existing);
    }
    return existing;
  };

  const bowlerMap = new Map<string, BowlerStats>();
  const ensureBowler = (name: string): BowlerStats => {
    let existing = bowlerMap.get(name);
    if (!existing) {
      existing = {
        name,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        economy: 0,
        isCurrent: false,
      };
      bowlerMap.set(name, existing);
    }
    return existing;
  };

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
  const fallOfWickets: FallOfWicket[] = [];
  const overMap = new Map<number, { balls: BallRecord[]; runs: number; wickets: number; legalBalls: number; bowler: string }>();

  let striker = battingTeam.players[0];
  let nonStriker = battingTeam.players[1];
  let nextBatterIdx = 2;
  let currentBowler = getNextBowler(bowlingTeam, 1);

  ensureBatter(striker).atCrease = true;
  ensureBatter(nonStriker).atCrease = true;

  for (const ball of balls) {
    runs += ball.totalRuns;
    if (ball.isLegal) {
      legalBalls += 1;
    }

    // Extras tally
    if (ball.extraType === 'WD') {
      extras.wides += ball.extraRuns;
      extras.total += ball.extraRuns;
    } else if (ball.extraType === 'NB') {
      extras.noBalls += ball.extraRuns;
      extras.total += ball.extraRuns;
    } else if (ball.extraType === 'B') {
      extras.byes += ball.extraRuns;
      extras.total += ball.extraRuns;
    } else if (ball.extraType === 'LB') {
      extras.legByes += ball.extraRuns;
      extras.total += ball.extraRuns;
    }

    // Batter stats
    const batStats = ensureBatter(ball.batter);
    const nsStats = ensureBatter(ball.nonStriker);
    batStats.atCrease = true;
    nsStats.atCrease = true;
    batStats.runs += ball.runsOffBat;
    if (ball.extraType !== 'WD') {
      batStats.balls += 1;
    }
    if (ball.runsOffBat === 4) batStats.fours += 1;
    if (ball.runsOffBat === 6) batStats.sixes += 1;
    batStats.strikeRate = batStats.balls > 0 ? Number(((batStats.runs / batStats.balls) * 100).toFixed(1)) : 0;

    // Bowler stats
    const bowlStats = ensureBowler(ball.bowler);
    currentBowler = ball.bowler;
    if (ball.isLegal) bowlStats.legalBalls += 1;
    if (ball.extraType === 'WD') bowlStats.wides += 1;
    if (ball.extraType === 'NB') bowlStats.noBalls += 1;
    const chargedToBowler =
      ball.extraType === 'B' || ball.extraType === 'LB' ? 0 : ball.runsOffBat + ball.extraRuns;
    bowlStats.runsConceded += chargedToBowler;
    if (ball.isWicket && ball.wicketType !== 'run_out') {
      bowlStats.wickets += 1;
    }
    bowlStats.overs = formatOvers(bowlStats.legalBalls);
    bowlStats.economy = calculateRunRate(bowlStats.runsConceded, bowlStats.legalBalls);

    // Over map
    let overEntry = overMap.get(ball.over);
    if (!overEntry) {
      overEntry = { balls: [], runs: 0, wickets: 0, legalBalls: 0, bowler: ball.bowler };
      overMap.set(ball.over, overEntry);
    }
    overEntry.balls.push(ball);
    overEntry.runs += ball.totalRuns;
    if (ball.isWicket) overEntry.wickets += 1;
    if (ball.isLegal) overEntry.legalBalls += 1;

    // Track crease state
    striker = ball.batter;
    nonStriker = ball.nonStriker;

    if (ball.isWicket) {
      wickets += 1;
      const outName = ball.dismissedBatter || ball.batter;
      const outStats = ensureBatter(outName);
      outStats.isOut = true;
      outStats.atCrease = false;
      outStats.dismissal = formatDismissal(ball);
      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        overs: formatOvers(legalBalls),
        batter: outName,
        dismissal: outStats.dismissal,
        seq: ball.seq,
      });

      const incoming = battingTeam.players[nextBatterIdx];
      nextBatterIdx += 1;
      if (incoming) {
        ensureBatter(incoming).atCrease = true;
        if (outName === striker) {
          striker = incoming;
        } else {
          nonStriker = incoming;
        }
      }
    }

    // Rotate strike on odd runs off bat (or byes/leg-byes)
    const ranRuns = ball.extraType === 'B' || ball.extraType === 'LB' ? ball.extraRuns : ball.runsOffBat;
    if (ranRuns % 2 === 1) {
      const tmp = striker;
      striker = nonStriker;
      nonStriker = tmp;
    }

    // Over completion rotation
    if (ball.isLegal && overEntry.legalBalls === 6) {
      const tmp = striker;
      striker = nonStriker;
      nonStriker = tmp;
      if (chargedToBowler === 0 && overEntry.runs === 0) {
        // Maiden check computed cleanly below too
      }
      currentBowler = getNextBowler(bowlingTeam, ball.over + 1);
    }
  }

  // Compute maidens accurately
  for (const [, overEntry] of overMap) {
    if (overEntry.legalBalls === 6) {
      const bowlerCharged = overEntry.balls.reduce((acc, b) => {
        if (b.extraType === 'B' || b.extraType === 'LB') return acc;
        return acc + b.runsOffBat + b.extraRuns;
      }, 0);
      if (bowlerCharged === 0) {
        const bStats = bowlerMap.get(overEntry.bowler);
        if (bStats) bStats.maidens += 1;
      }
    }
  }

  const maxLegalBalls = match.maxOvers * 6;
  const targetChased = target !== null && runs >= target;
  const isCompleted = wickets >= 10 || legalBalls >= maxLegalBalls || targetChased;

  // Mark striker / current bowler
  if (!isCompleted) {
    const s = batterMap.get(striker);
    if (s && !s.isOut) s.isOnStrike = true;
    const cb = ensureBowler(currentBowler);
    cb.isCurrent = true;
  }

  const overBreakdowns: OverBreakdown[] = Array.from(overMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([over, entry]) => ({
      over,
      runs: entry.runs,
      wickets: entry.wickets,
      legalBalls: entry.legalBalls,
      completed: entry.legalBalls >= 6,
      bucket: getBucketForRuns(entry.runs),
      balls: entry.balls.map((b) => ({
        seq: b.seq,
        label: formatBallBadge(b),
        totalRuns: b.totalRuns,
        isWicket: b.isWicket,
        isFour: b.runsOffBat === 4 && !b.isWicket,
        isSix: b.runsOffBat === 6 && !b.isWicket,
        isExtra: b.extraType !== null,
      })),
    }));

  const currentOver = Math.min(match.maxOvers, Math.floor(legalBalls / 6) + 1);
  const currentOverEntry = overBreakdowns.find((o) => o.over === currentOver && !o.completed);
  const nextOpenOverCandidate = (() => {
    if (isCompleted) return null;
    for (let o = 1; o <= match.maxOvers; o++) {
      const started = overMap.has(o);
      if (!started) return o;
    }
    return null;
  })();

  const requiredRuns = target !== null ? Math.max(0, target - runs) : null;
  const ballsRemaining = target !== null ? Math.max(0, maxLegalBalls - legalBalls) : null;
  const requiredRunRate =
    target !== null && requiredRuns !== null && ballsRemaining !== null
      ? ballsRemaining > 0
        ? Number(((requiredRuns * 6) / ballsRemaining).toFixed(2))
        : 0
      : null;

  return {
    innings: inningsNumber,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    batters: Array.from(batterMap.values()),
    bowlers: Array.from(bowlerMap.values()),
    fallOfWickets,
    overBreakdowns,
    recentBalls: [...balls].reverse().slice(0, 36),
    isCompleted,
    target,
    requiredRuns,
    ballsRemaining,
    requiredRunRate,
    striker,
    nonStriker,
    currentBowler,
    currentOver,
    currentOverBalls: currentOverEntry?.balls ?? [],
    nextOpenOver: nextOpenOverCandidate,
  };
}

export function computeMatchScoreboard(match: MatchRecord, allBalls: BallRecord[]): MatchScoreboard {
  const loopBalls = allBalls.filter((b) => b.loopNumber === match.currentLoop).sort((a, b) => a.seq - b.seq);
  const lastSeq = allBalls.length > 0 ? Math.max(...allBalls.map((b) => b.seq)) : 0;

  const inn1 = computeInningsScoreboard(match, 1, loopBalls, null);
  const hasInn2Balls = loopBalls.some((b) => b.innings === 2);
  const target = inn1.isCompleted ? inn1.runs + 1 : null;
  const inn2 = inn1.isCompleted || hasInn2Balls ? computeInningsScoreboard(match, 2, loopBalls, target) : null;

  const activeInnings: 1 | 2 = inn2 ? 2 : 1;
  let status: MatchScoreboard['status'] = 'live';
  let resultText: string | null = null;

  if (inn2 && inn2.isCompleted) {
    status = 'completed';
    if (inn2.runs >= (target ?? Infinity)) {
      const wicketsLeft = Math.max(1, 10 - inn2.wickets);
      resultText = `${inn2.battingTeam.shortName} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (inn2.runs === inn1.runs) {
      resultText = 'Match tied';
    } else {
      const runMargin = inn1.runs - inn2.runs;
      resultText = `${inn1.battingTeam.shortName} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
    }
  } else if (inn1.isCompleted && !inn2) {
    status = 'innings_break';
    resultText = `Innings break · Target ${inn1.runs + 1}`;
  }

  // Top scorer & top wicket taker across match
  const inningsList = inn2 ? [inn1, inn2] : [inn1];
  let topScorer: MatchScoreboard['topScorer'] = null;
  let topWicketTaker: MatchScoreboard['topWicketTaker'] = null;

  for (const inn of inningsList) {
    for (const bat of inn.batters) {
      if (
        !topScorer ||
        bat.runs > topScorer.runs ||
        (bat.runs === topScorer.runs && bat.balls < topScorer.balls)
      ) {
        if (bat.runs > 0 || bat.balls > 0) {
          topScorer = {
            name: bat.name,
            runs: bat.runs,
            balls: bat.balls,
            teamCode: inn.battingTeam.code,
            innings: inn.innings,
          };
        }
      }
    }
    for (const bowl of inn.bowlers) {
      if (
        !topWicketTaker ||
        bowl.wickets > topWicketTaker.wickets ||
        (bowl.wickets === topWicketTaker.wickets && bowl.runsConceded < topWicketTaker.runsConceded)
      ) {
        if (bowl.wickets > 0) {
          topWicketTaker = {
            name: bowl.name,
            wickets: bowl.wickets,
            runsConceded: bowl.runsConceded,
            teamCode: inn.bowlingTeam.code,
            innings: inn.innings,
          };
        }
      }
    }
  }

  return {
    matchId: match.id,
    loopNumber: match.currentLoop,
    status,
    activeInnings,
    lastSeq,
    resultText,
    innings: inningsList,
    topScorer,
    topWicketTaker,
  };
}
