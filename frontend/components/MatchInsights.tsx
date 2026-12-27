import React, { useMemo, useState } from 'react';
import { Flame, Hand, ShieldAlert, Zap } from 'lucide-react';
import { api } from '../api';
import { BallRecord, MatchPollState, MatchScoreboard, ReactionKey } from '../types';

interface MatchInsightsProps {
  matchId: string;
  scoreboard: MatchScoreboard;
  balls: BallRecord[];
  poll: MatchPollState | null;
  reactions: Record<ReactionKey, number>;
  latestReaction: ReactionKey | null;
  token: string | null;
  onPollUpdate: (poll: MatchPollState) => void;
  onReactionsUpdate: (reactions: Record<ReactionKey, number>) => void;
}

/**
 * Estimates batting team win probability from live match state:
 * wickets in hand, current scoring rate, and chase pressure.
 */
function estimateWinProbability(scoreboard: MatchScoreboard): {
  battingPct: number;
  battingCode: string;
  bowlingCode: string;
} {
  const inn =
    scoreboard.innings.find((i) => i.innings === scoreboard.activeInnings) ?? scoreboard.innings[0];
  const battingCode = inn.battingTeam.code;
  const bowlingCode = inn.bowlingTeam.code;

  if (scoreboard.status === 'completed' && scoreboard.resultText) {
    const batWon = scoreboard.resultText.startsWith(inn.battingTeam.shortName);
    return {
      battingPct: batWon ? 100 : scoreboard.resultText === 'Match tied' ? 50 : 0,
      battingCode,
      bowlingCode,
    };
  }

  let logit = 0;
  if (inn.innings === 1) {
    const wicketsInHand = 10 - inn.wickets;
    const rateDelta = inn.legalBalls > 0 ? inn.runRate - 8.5 : 0;
    logit = (wicketsInHand - 6.5) * 0.22 + rateDelta * 0.14;
  } else if (inn.target !== null && inn.requiredRuns !== null && inn.ballsRemaining !== null) {
    if (inn.requiredRuns <= 0) {
      return { battingPct: 100, battingCode, bowlingCode };
    }
    if (inn.ballsRemaining <= 0 || inn.wickets >= 10) {
      return { battingPct: 0, battingCode, bowlingCode };
    }
    const rrr = (inn.requiredRuns * 6) / inn.ballsRemaining;
    const wicketsInHand = 10 - inn.wickets;
    logit = (9.0 - rrr) * 0.34 + (wicketsInHand - 5) * 0.28;
  }

  const rawPct = 100 / (1 + Math.exp(-logit));
  const clamped = Math.max(4, Math.min(96, Math.round(rawPct)));
  return { battingPct: clamped, battingCode, bowlingCode };
}

/**
 * Computes current unbroken partnership runs and legal balls since the last fall of wicket.
 */
function computeCurrentPartnership(balls: BallRecord[], scoreboard: MatchScoreboard): {
  runs: number;
  balls: number;
  pairLabel: string;
} {
  const inn =
    scoreboard.innings.find((i) => i.innings === scoreboard.activeInnings) ?? scoreboard.innings[0];
  const innBalls = balls
    .filter((b) => b.loopNumber === scoreboard.loopNumber && b.innings === inn.innings)
    .sort((a, b) => a.seq - b.seq);

  let runs = 0;
  let legalBalls = 0;
  for (let i = innBalls.length - 1; i >= 0; i--) {
    const b = innBalls[i];
    if (b.isWicket) break;
    runs += b.totalRuns;
    if (b.extraType !== 'WD') legalBalls += 1;
  }
  return {
    runs,
    balls: legalBalls,
    pairLabel: `${inn.striker.split(' ').slice(-1)[0]} & ${inn.nonStriker.split(' ').slice(-1)[0]}`,
  };
}

const REACTION_BUTTONS: Array<{ key: ReactionKey; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'fire', label: 'Big Shot', Icon: Flame },
  { key: 'clap', label: 'Classic', Icon: Hand },
  { key: 'wicket', label: 'Wicket!', Icon: Zap },
  { key: 'tense', label: 'Tense', Icon: ShieldAlert },
];

export const MatchInsights: React.FC<MatchInsightsProps> = ({
  matchId,
  scoreboard,
  balls,
  poll,
  reactions,
  latestReaction,
  token,
  onPollUpdate,
  onReactionsUpdate,
}) => {
  const [votedOption, setVotedOption] = useState<string | null>(null);
  const [reactCooldown, setReactCooldown] = useState(false);

  const voterId = useMemo(() => {
    try {
      const existing = sessionStorage.getItem('krikbuzz-voter-id');
      if (existing) return existing;
      const created = `v_${Math.random().toString(36).slice(2, 12)}`;
      sessionStorage.setItem('krikbuzz-voter-id', created);
      return created;
    } catch {
      return `v_${Math.random().toString(36).slice(2, 12)}`;
    }
  }, []);

  const winProb = estimateWinProbability(scoreboard);
  const bowlingPct = 100 - winProb.battingPct;
  const partnership = computeCurrentPartnership(balls, scoreboard);

  const handleVote = async (optionId: string) => {
    try {
      const res = await api.votePoll(matchId, optionId, voterId, token);
      onPollUpdate(res.poll);
      setVotedOption(optionId);
    } catch {
      // Ignore transient vote failure silently
    }
  };

  const handleReaction = async (key: ReactionKey) => {
    if (reactCooldown) return;
    setReactCooldown(true);
    try {
      const res = await api.sendReaction(matchId, key);
      onReactionsUpdate(res.reactions);
    } catch {
      // Ignore transient reaction failure
    } finally {
      setTimeout(() => setReactCooldown(false), 350);
    }
  };

  return (
    <div className="space-y-4">
      {/* Live Win Probability & Partnership Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
        <section
          aria-label="Win probability estimator"
          className="rounded-2xl border border-[#E2E5DF] bg-white p-4 sm:col-span-7 dark:border-[#22302B] dark:bg-[#121A17]"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#55605B] dark:text-[#9CA8A3]">
              Live win probability
            </h3>
            <span className="font-mono text-xs text-[#6A7570] tabular-nums dark:text-[#86948E]">
              Momentum model
            </span>
          </div>

          <div className="mt-2.5 flex items-baseline justify-between text-sm font-semibold tabular-nums">
            <span className="text-[#0D6B4B] dark:text-[#34D399]">
              {winProb.battingCode} {winProb.battingPct}%
            </span>
            <span className="text-[#B91C1C] dark:text-[#F87171]">
              {winProb.bowlingCode} {bowlingPct}%
            </span>
          </div>

          <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-[#ECEFE9] dark:bg-[#1C2723]">
            <div
              className="h-full bg-[#0D6B4B] transition-all duration-500 dark:bg-[#22A072]"
              style={{ width: `${winProb.battingPct}%` }}
            />
            <div
              className="h-full bg-[#B91C1C] transition-all duration-500 dark:bg-[#E05252]"
              style={{ width: `${bowlingPct}%` }}
            />
          </div>
        </section>

        <section
          aria-label="Current partnership"
          className="rounded-2xl border border-[#E2E5DF] bg-white p-4 sm:col-span-5 dark:border-[#22302B] dark:bg-[#121A17]"
        >
          <p className="text-xs font-semibold text-[#55605B] dark:text-[#9CA8A3]">
            Current partnership
          </p>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold leading-none text-[#111815] tabular-nums dark:text-[#F1F5F3]">
              {partnership.runs}
            </span>
            <span className="font-mono text-xs text-[#6A7570] tabular-nums dark:text-[#86948E]">
              ({partnership.balls} ball{partnership.balls === 1 ? '' : 's'})
            </span>
          </div>
          <p className="mt-1 truncate text-xs text-[#55605B] dark:text-[#9CA8A3]">
            {partnership.pairLabel}
          </p>
        </section>
      </div>

      {/* Live Crowd Reactions & Fan Poll */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section
          aria-label="Crowd reactions"
          className="rounded-2xl border border-[#E2E5DF] bg-white p-4 xl:col-span-6 dark:border-[#22302B] dark:bg-[#121A17]"
        >
          <h3 className="text-xs font-semibold text-[#55605B] dark:text-[#9CA8A3]">
            Live crowd pulse
          </h3>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {REACTION_BUTTONS.map(({ key, label, Icon }) => {
              const activePulse = latestReaction === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => void handleReaction(key)}
                  className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-center transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] ${
                    activePulse
                      ? 'border-[#0D6B4B] bg-[#EFFAF5] text-[#0D6B4B] dark:border-[#22A072] dark:bg-[#132920] dark:text-[#6EE7B7]'
                      : 'border-[#E2E5DF] bg-[#FAFBF9] text-[#2E3834] hover:bg-[#EFF2EC] dark:border-[#24342E] dark:bg-[#0D1412] dark:text-[#D1DBD6] dark:hover:bg-[#17221E]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="text-[11px] font-medium leading-none whitespace-nowrap">{label}</span>
                  <span className="font-mono text-[10px] text-[#6A7570] tabular-nums dark:text-[#86948E]">
                    {reactions[key] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {poll && (
          <section
            aria-label="Live fan poll"
            className="rounded-2xl border border-[#E2E5DF] bg-white p-4 xl:col-span-6 dark:border-[#22302B] dark:bg-[#121A17]"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#55605B] dark:text-[#9CA8A3]">
                {poll.question}
              </h3>
              <span className="font-mono text-[11px] text-[#6A7570] tabular-nums dark:text-[#86948E]">
                {poll.totalVotes} vote{poll.totalVotes === 1 ? '' : 's'}
              </span>
            </div>

            <div className="mt-2.5 space-y-2">
              {poll.options.map((opt) => {
                const pct = poll.totalVotes > 0 ? Math.round((opt.votes / poll.totalVotes) * 100) : 0;
                const selected = votedOption === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void handleVote(opt.id)}
                    className={`relative block w-full overflow-hidden rounded-lg border px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] ${
                      selected
                        ? 'border-[#0D6B4B] dark:border-[#22A072]'
                        : 'border-[#E2E5DF] hover:border-[#C5CCC2] dark:border-[#24342E] dark:hover:border-[#344A42]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute inset-y-0 left-0 transition-all duration-500 ${
                        selected
                          ? 'bg-[#0D6B4B]/18 dark:bg-[#22A072]/25'
                          : 'bg-[#ECEFE9] dark:bg-[#1B2622]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                    <span className="relative z-10 flex items-center justify-between gap-2 font-medium text-[#111815] dark:text-[#F1F5F3]">
                      <span>{opt.label}</span>
                      <span className="font-mono tabular-nums text-[#55605B] dark:text-[#C5D0CB]">
                        {pct}%
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
