import crypto from 'crypto';
import { generateBallCommentary, generateInningsSummary } from './ai.ts';
import { computeMatchScoreboard, formatOvers, isLegalDelivery } from './cricket.ts';
import { KrikbuzzStore } from './store.ts';
import { BallRecord, ExtraType, MatchScoreboard, WicketType } from './types.ts';
import { MatchWebSocketHub } from './wsHub.ts';

export interface SimulateBallInput {
  runsOffBat?: number;
  extraType?: ExtraType;
  extraRuns?: number;
  isWicket?: boolean;
  wicketType?: WicketType;
  fielder?: string | null;
}

export interface SimulationResult {
  ball: BallRecord;
  scoreboard: MatchScoreboard;
  overCompleted: boolean;
  inningsEnded: boolean;
  matchEnded: boolean;
}

const DEFAULT_INTERVAL_MS = 2800; // < 3 seconds guaranteed for always-live demo match

export class BallSimulator {
  private readonly store: KrikbuzzStore;
  private readonly wsHub: MatchWebSocketHub;
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly paused = new Set<string>();
  private readonly loopCooldown = new Map<string, boolean>();
  private readonly intervalMs: number;
  private readonly enableAiCommentary: boolean;

  constructor(
    store: KrikbuzzStore,
    wsHub: MatchWebSocketHub,
    opts?: { intervalMs?: number; enableAiCommentary?: boolean }
  ) {
    this.store = store;
    this.wsHub = wsHub;
    this.intervalMs = opts?.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.enableAiCommentary = opts?.enableAiCommentary ?? true;
  }

  startMatchLoop(matchId: string): void {
    this.paused.delete(matchId);
    if (this.timers.has(matchId)) return;

    // Seed initial deliveries on cold start so visitors see an active scoreboard right away
    const match = this.store.getMatch(matchId);
    if (match && this.store.getCurrentLoopBalls(matchId).length === 0) {
      for (let i = 0; i < 4; i++) {
        void this.simulateNextBall(matchId, undefined, { skipAi: i < 2 });
      }
    }

    const timer = setInterval(() => {
      if (this.paused.has(matchId) || this.loopCooldown.get(matchId)) {
        return;
      }
      void this.tick(matchId);
    }, this.intervalMs);

    this.timers.set(matchId, timer);
  }

  pauseMatchLoop(matchId: string): void {
    this.paused.add(matchId);
  }

  isRunning(matchId: string): boolean {
    return this.timers.has(matchId) && !this.paused.has(matchId);
  }

  stopAll(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
  }

  private async tick(matchId: string): Promise<void> {
    const match = this.store.getMatch(matchId);
    if (!match) return;
    const loopBalls = this.store.getCurrentLoopBalls(matchId);
    const sb = computeMatchScoreboard(match, loopBalls);

    if (sb.status === 'completed') {
      // Wait briefly before looping forever with strictly increasing seq
      this.loopCooldown.set(matchId, true);
      setTimeout(async () => {
        try {
          const next = this.store.startNextLoop(matchId);
          if (next) {
            const freshSb = computeMatchScoreboard(next, []);
            await this.wsHub.broadcast({
              type: 'match_loop',
              matchId,
              loopNumber: next.currentLoop,
              scoreboard: freshSb,
            });
          }
        } finally {
          this.loopCooldown.set(matchId, false);
        }
      }, 6000);
      return;
    }

    await this.simulateNextBall(matchId);
  }

  private pickRandomOutcome(): Required<Pick<SimulateBallInput, 'runsOffBat' | 'extraType' | 'extraRuns' | 'isWicket' | 'wicketType' | 'fielder'>> {
    const r = Math.random();
    const fielders = ['Jadeja', 'Pandya', 'Maxwell', 'Marsh', 'Cummins', 'Kohli', 'Pant', 'Inglis'];
    const randomFielder = () => fielders[Math.floor(Math.random() * fielders.length)];

    if (r < 0.065) {
      const wicketRoll = Math.random();
      const wicketType: WicketType =
        wicketRoll < 0.45 ? 'caught' : wicketRoll < 0.7 ? 'bowled' : wicketRoll < 0.85 ? 'lbw' : wicketRoll < 0.94 ? 'run_out' : 'stumped';
      return {
        runsOffBat: 0,
        extraType: null,
        extraRuns: 0,
        isWicket: true,
        wicketType,
        fielder: wicketType === 'caught' || wicketType === 'run_out' || wicketType === 'stumped' ? randomFielder() : null,
      };
    }
    if (r < 0.11) {
      return { runsOffBat: 0, extraType: 'WD', extraRuns: Math.random() < 0.85 ? 1 : 2, isWicket: false, wicketType: null, fielder: null };
    }
    if (r < 0.135) {
      const nbBat = Math.random() < 0.55 ? 0 : Math.random() < 0.6 ? 1 : 4;
      return { runsOffBat: nbBat, extraType: 'NB', extraRuns: 1, isWicket: false, wicketType: null, fielder: null };
    }
    if (r < 0.155) {
      return { runsOffBat: 0, extraType: 'LB', extraRuns: Math.random() < 0.7 ? 1 : 2, isWicket: false, wicketType: null, fielder: null };
    }
    if (r < 0.34) return { runsOffBat: 0, extraType: null, extraRuns: 0, isWicket: false, wicketType: null, fielder: null };
    if (r < 0.65) return { runsOffBat: 1, extraType: null, extraRuns: 0, isWicket: false, wicketType: null, fielder: null };
    if (r < 0.78) return { runsOffBat: 2, extraType: null, extraRuns: 0, isWicket: false, wicketType: null, fielder: null };
    if (r < 0.91) return { runsOffBat: 4, extraType: null, extraRuns: 0, isWicket: false, wicketType: null, fielder: null };
    return { runsOffBat: 6, extraType: null, extraRuns: 0, isWicket: false, wicketType: null, fielder: null };
  }

  async simulateNextBall(
    matchId: string,
    override?: SimulateBallInput,
    opts?: { skipAi?: boolean }
  ): Promise<SimulationResult> {
    const match = this.store.getMatch(matchId);
    if (!match) {
      throw new Error('MATCH_NOT_FOUND');
    }

    let loopBalls = this.store.getCurrentLoopBalls(matchId);
    let beforeSb = computeMatchScoreboard(match, loopBalls);

    // If match was already completed and admin triggers simulate step, roll into a fresh loop
    if (beforeSb.status === 'completed') {
      this.store.startNextLoop(matchId);
      loopBalls = [];
      beforeSb = computeMatchScoreboard(match, loopBalls);
      await this.wsHub.broadcast({
        type: 'match_loop',
        matchId,
        loopNumber: match.currentLoop,
        scoreboard: beforeSb,
      });
    }

    const activeInningsNum: 1 | 2 = beforeSb.status === 'innings_break' ? 2 : beforeSb.activeInnings;
    const activeInn =
      beforeSb.innings.find((i) => i.innings === activeInningsNum) ??
      computeMatchScoreboard(
        match,
        loopBalls
      ).innings[0];

    const battingTeam = activeInningsNum === 1 ? match.teams[0] : match.teams[1];
    const bowlingTeam = activeInningsNum === 1 ? match.teams[1] : match.teams[0];
    const isFreshInnings2 = beforeSb.status === 'innings_break';

    const striker = isFreshInnings2 ? battingTeam.players[0] : activeInn.striker;
    const nonStriker = isFreshInnings2 ? battingTeam.players[1] : activeInn.nonStriker;
    const bowler = isFreshInnings2
      ? bowlingTeam.bowlers[0] ?? bowlingTeam.players[0]
      : activeInn.currentBowler;
    const prevLegalBalls = isFreshInnings2 ? 0 : activeInn.legalBalls;
    const over = Math.floor(prevLegalBalls / 6) + 1;

    const chosen = override
      ? {
          runsOffBat: Math.max(0, Math.min(6, Math.floor(override.runsOffBat ?? 0))),
          extraType: override.extraType ?? null,
          extraRuns:
            override.extraRuns !== undefined
              ? Math.max(0, Math.min(5, Math.floor(override.extraRuns)))
              : override.extraType === 'WD' || override.extraType === 'NB'
              ? 1
              : override.extraType === 'B' || override.extraType === 'LB'
              ? 1
              : 0,
          isWicket: Boolean(override.isWicket),
          wicketType: override.isWicket ? override.wicketType ?? 'caught' : null,
          fielder: override.fielder ?? (override.isWicket && (override.wicketType === 'caught' || !override.wicketType) ? bowlingTeam.players[0] : null),
        }
      : this.pickRandomOutcome();

    const isLegal = isLegalDelivery(chosen.extraType);
    const legalBallIndex = prevLegalBalls + (isLegal ? 1 : 0);
    const ballInOver = isLegal ? ((legalBallIndex - 1) % 6) + 1 : prevLegalBalls % 6;
    const seq = this.store.allocateSeq(matchId);

    const ball: BallRecord = {
      id: `ball_${crypto.randomUUID().slice(0, 12)}`,
      matchId,
      seq,
      loopNumber: match.currentLoop,
      innings: activeInningsNum,
      over,
      ballInOver,
      legalBallIndex,
      batter: striker,
      nonStriker,
      bowler,
      runsOffBat: chosen.runsOffBat,
      extraRuns: chosen.extraRuns,
      totalRuns: chosen.runsOffBat + chosen.extraRuns,
      extraType: chosen.extraType,
      isLegal,
      isWicket: chosen.isWicket,
      wicketType: chosen.wicketType,
      dismissedBatter: chosen.isWicket ? striker : null,
      fielder: chosen.fielder,
      commentary: null,
      commentaryStatus: 'pending',
      createdAt: new Date().toISOString(),
    };

    this.store.addBall(ball);

    const updatedLoopBalls = this.store.getCurrentLoopBalls(matchId);
    const afterSb = computeMatchScoreboard(match, updatedLoopBalls);
    this.store.updateMatchStatus(matchId, afterSb.status);

    const updatedInn = afterSb.innings.find((i) => i.innings === activeInningsNum)!;
    const overEntry = updatedInn.overBreakdowns.find((o) => o.over === over);
    const overCompleted = Boolean(isLegal && overEntry && overEntry.legalBalls === 6);
    const inningsEnded = updatedInn.isCompleted && (!activeInn.isCompleted || isFreshInnings2);
    const matchEnded = afterSb.status === 'completed';

    // Immediately fan out ball over WebSocket (< 50ms) — NEVER blocked on AI commentary!
    await this.wsHub.broadcast({
      type: 'ball',
      matchId,
      seq: ball.seq,
      ball,
      scoreboard: afterSb,
    });

    // Score predictions automatically when an over finishes (6 legal deliveries)
    if (overCompleted && overEntry) {
      const scored = this.store.scoreCompletedOver(matchId, match.currentLoop, activeInningsNum, over, overEntry.runs);
      if (scored.length > 0) {
        await this.wsHub.broadcast({
          type: 'leaderboard_update',
          matchId,
          innings: activeInningsNum,
          over,
          actualRuns: overEntry.runs,
          leaderboard: this.store.getLeaderboard(matchId),
        });
      }
    }

    // Async non-blocking AI commentary per ball
    if (this.enableAiCommentary && !opts?.skipAi) {
      void this.attachAiCommentary(ball, updatedInn.battingTeam.code, updatedInn.bowlingTeam.code, `${updatedInn.runs}/${updatedInn.wickets}`, formatOvers(updatedInn.legalBalls));
    }

    // Async non-blocking AI innings summary with 3 highlights (G2)
    if (this.enableAiCommentary && inningsEnded) {
      void this.attachInningsSummary(matchId, activeInningsNum);
    }

    return {
      ball,
      scoreboard: afterSb,
      overCompleted,
      inningsEnded,
      matchEnded,
    };
  }

  private async attachAiCommentary(
    ball: BallRecord,
    battingTeamCode: string,
    bowlingTeamCode: string,
    score: string,
    overs: string
  ): Promise<void> {
    try {
      const line = await generateBallCommentary(ball, {
        battingTeamCode,
        bowlingTeamCode,
        score,
        overs,
      });
      this.store.updateBallCommentary(ball.matchId, ball.seq, line, 'ready');
      await this.wsHub.broadcast({
        type: 'commentary',
        matchId: ball.matchId,
        seq: ball.seq,
        commentary: line,
      });
    } catch {
      this.store.updateBallCommentary(ball.matchId, ball.seq, null, 'error');
    }
  }

  private async attachInningsSummary(matchId: string, inningsNumber: 1 | 2): Promise<void> {
    const match = this.store.getMatch(matchId);
    if (!match) return;
    const sb = computeMatchScoreboard(match, this.store.getCurrentLoopBalls(matchId));
    const inn = sb.innings.find((i) => i.innings === inningsNumber);
    if (!inn) return;

    try {
      const generated = await generateInningsSummary(match, inn);
      const record = this.store.saveInningsSummary({
        id: `sum_${crypto.randomUUID().slice(0, 12)}`,
        generatedAt: new Date().toISOString(),
        ...generated,
      });
      await this.wsHub.broadcast({
        type: 'innings_summary',
        matchId,
        summary: record,
      });
    } catch (err) {
      console.warn('[simulator] Innings summary unavailable:', err instanceof Error ? err.message : err);
    }
  }
}
