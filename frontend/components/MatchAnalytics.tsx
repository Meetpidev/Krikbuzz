import React from 'react';
import { BallRecord, InningsScoreboard, MatchScoreboard } from '../types';

interface PhaseRow {
  label: string;
  rangeLabel: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  fours: number;
  sixes: number;
  runRate: number;
}

interface PartnershipRow {
  wicketLabel: string;
  pair: string;
  runs: number;
  legalBalls: number;
  unbroken: boolean;
}

interface MatchupStats {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  wickets: number;
  dots: number;
  strikeRate: number;
}

/**
 * Splits an innings into Powerplay, Middle, and Death phases dynamically for any maxOvers.
 */
function computePhases(
  innBalls: BallRecord[],
  maxOvers: number
): PhaseRow[] {
  const safeMax = Math.max(3, maxOvers);
  const ppEnd = Math.max(1, Math.round(safeMax * 0.33));
  const midEnd = Math.max(ppEnd + 1, Math.round(safeMax * 0.67));

  const defs = [
    { label: 'Powerplay', start: 1, end: ppEnd },
    { label: 'Middle', start: ppEnd + 1, end: Math.min(midEnd, safeMax) },
    { label: 'Death', start: Math.min(midEnd + 1, safeMax), end: safeMax },
  ].filter((d) => d.start <= d.end);

  return defs.map((d) => {
    const slice = innBalls.filter((b) => b.over >= d.start && b.over <= d.end);
    const runs = slice.reduce((sum, b) => sum + b.totalRuns, 0);
    const wickets = slice.filter((b) => b.isWicket).length;
    const legalBalls = slice.filter((b) => b.isLegal).length;
    const fours = slice.filter((b) => b.runsOffBat === 4).length;
    const sixes = slice.filter((b) => b.runsOffBat === 6).length;
    const runRate = legalBalls > 0 ? (runs * 6) / legalBalls : 0;
    return {
      label: d.label,
      rangeLabel: d.start === d.end ? `Ov ${d.start}` : `Ov ${d.start}–${d.end}`,
      runs,
      wickets,
      legalBalls,
      fours,
      sixes,
      runRate,
    };
  });
}

/**
 * Reconstructs every partnership in an innings from ordered deliveries.
 */
function computePartnerships(innBalls: BallRecord[], inn: InningsScoreboard): PartnershipRow[] {
  if (innBalls.length === 0) return [];
  const ordered = [...innBalls].sort((a, b) => a.seq - b.seq);
  const rows: PartnershipRow[] = [];

  let runs = 0;
  let legalBalls = 0;
  let batters = new Set<string>();
  let wicketNumber = 1;

  for (const ball of ordered) {
    batters.add(ball.batter);
    batters.add(ball.nonStriker);
    runs += ball.totalRuns;
    if (ball.isLegal) legalBalls += 1;

    if (ball.isWicket) {
      const names = Array.from(batters).slice(0, 2);
      rows.push({
        wicketLabel: `${wicketNumber}${wicketOrdinal(wicketNumber)} wkt`,
        pair: names.map((n) => n.split(' ').slice(-1)[0]).join(' & '),
        runs,
        legalBalls,
        unbroken: false,
      });
      wicketNumber += 1;
      runs = 0;
      legalBalls = 0;
      batters = new Set<string>();
    }
  }

  if (runs > 0 || legalBalls > 0) {
    rows.push({
      wicketLabel: `${wicketNumber}${wicketOrdinal(wicketNumber)} wkt`,
      pair: `${inn.striker.split(' ').slice(-1)[0]} & ${inn.nonStriker.split(' ').slice(-1)[0]}`,
      runs,
      legalBalls,
      unbroken: !inn.isCompleted,
    });
  }

  return rows;
}

function wicketOrdinal(n: number): string {
  if (n % 100 >= 11 && n % 100 <= 13) return 'th';
  if (n % 10 === 1) return 'st';
  if (n % 10 === 2) return 'nd';
  if (n % 10 === 3) return 'rd';
  return 'th';
}

/**
 * Aggregates head-to-head stats for the current striker against the current bowler.
 */
function computeMatchup(
  innBalls: BallRecord[],
  striker: string,
  bowler: string
): MatchupStats {
  const duels = innBalls.filter((b) => b.batter === striker && b.bowler === bowler);
  let runs = 0;
  let balls = 0;
  let fours = 0;
  let sixes = 0;
  let wickets = 0;
  let dots = 0;

  for (const b of duels) {
    runs += b.runsOffBat;
    if (b.extraType !== 'WD') balls += 1;
    if (b.runsOffBat === 4) fours += 1;
    if (b.runsOffBat === 6) sixes += 1;
    if (b.isWicket && (b.dismissedBatter === striker || !b.dismissedBatter)) wickets += 1;
    if (b.totalRuns === 0 && !b.isWicket && b.isLegal) dots += 1;
  }

  return {
    runs,
    balls,
    fours,
    sixes,
    wickets,
    dots,
    strikeRate: balls > 0 ? (runs * 100) / balls : 0,
  };
}

interface LiveMomentumStripProps {
  scoreboard: MatchScoreboard;
  balls: BallRecord[];
  maxOvers: number;
}

/**
 * Compact live card pair for the Home/Live tab:
 * Projected Score / Chase Pace + Active Striker vs Bowler Matchup.
 */
export const LiveMomentumStrip: React.FC<LiveMomentumStripProps> = ({
  scoreboard,
  balls,
  maxOvers,
}) => {
  const inn =
    scoreboard.innings.find((i) => i.innings === scoreboard.activeInnings) ?? scoreboard.innings[0];
  const innBalls = balls.filter(
    (b) => b.loopNumber === scoreboard.loopNumber && b.innings === inn.innings
  );

  const ballsLeft = Math.max(0, maxOvers * 6 - inn.legalBalls);
  const oversLeft = ballsLeft / 6;
  const projAtCrr = Math.round(inn.runs + inn.runRate * oversLeft);
  const projAt10 = Math.round(inn.runs + 10 * oversLeft);
  const projAt12 = Math.round(inn.runs + 12 * oversLeft);

  const matchup = computeMatchup(innBalls, inn.striker, inn.currentBowler);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
      {/* Projected Score or Chase Equation */}
      <section
        aria-label={inn.innings === 1 ? 'Projected score' : 'Chase calculator'}
        className="rounded-2xl border border-[#E2E5DF] bg-white p-4 sm:col-span-6 dark:border-[#22302B] dark:bg-[#121A17]"
      >
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#55605B] dark:text-[#9CA8A3]">
            {inn.innings === 1 ? 'Projected total' : 'Chase equation'}
          </h3>
          <span className="font-mono text-[11px] text-[#6A7570] tabular-nums dark:text-[#86948E]">
            {ballsLeft} ball{ballsLeft === 1 ? '' : 's'} left
          </span>
        </div>

        {inn.innings === 1 ? (
          <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-[#ECEFE9] bg-[#FAFBF9] py-2 dark:border-[#1E2A25] dark:bg-[#0D1412]">
              <dt className="text-[10px] font-medium text-[#6A7570] dark:text-[#86948E]">
                At {inn.runRate.toFixed(1)}
              </dt>
              <dd className="mt-0.5 font-mono text-base font-bold text-[#0D6B4B] tabular-nums dark:text-[#34D399]">
                {inn.legalBalls > 0 ? projAtCrr : '—'}
              </dd>
            </div>
            <div className="rounded-xl border border-[#ECEFE9] bg-[#FAFBF9] py-2 dark:border-[#1E2A25] dark:bg-[#0D1412]">
              <dt className="text-[10px] font-medium text-[#6A7570] dark:text-[#86948E]">
                At 10.0
              </dt>
              <dd className="mt-0.5 font-mono text-base font-semibold text-[#111815] tabular-nums dark:text-[#F1F5F3]">
                {projAt10}
              </dd>
            </div>
            <div className="rounded-xl border border-[#ECEFE9] bg-[#FAFBF9] py-2 dark:border-[#1E2A25] dark:bg-[#0D1412]">
              <dt className="text-[10px] font-medium text-[#6A7570] dark:text-[#86948E]">
                At 12.0
              </dt>
              <dd className="mt-0.5 font-mono text-base font-semibold text-[#B45309] tabular-nums dark:text-[#FBBF24]">
                {projAt12}
              </dd>
            </div>
          </dl>
        ) : (
          <div className="mt-2.5 flex items-baseline justify-between gap-3">
            <div>
              <p className="font-display text-3xl font-bold leading-none text-[#111815] tabular-nums dark:text-[#F1F5F3]">
                {inn.requiredRuns !== null && inn.requiredRuns <= 0
                  ? 'Target reached'
                  : `${Math.max(0, inn.requiredRuns ?? 0)}`}
              </p>
              {inn.requiredRuns !== null && inn.requiredRuns > 0 && (
                <p className="mt-1 text-xs text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
                  needed off {inn.ballsRemaining ?? 0} balls
                </p>
              )}
            </div>
            <div className="text-right font-mono tabular-nums">
              <p className="text-xs text-[#6A7570] dark:text-[#86948E]">Required rate</p>
              <p className="text-lg font-bold text-[#B45309] dark:text-[#FBBF24]">
                {inn.requiredRunRate !== null ? inn.requiredRunRate.toFixed(2) : '—'}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Active Striker vs Bowler Head-to-Head */}
      <section
        aria-label="Batter vs bowler matchup"
        className="rounded-2xl border border-[#E2E5DF] bg-white p-4 sm:col-span-6 dark:border-[#22302B] dark:bg-[#121A17]"
      >
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#55605B] dark:text-[#9CA8A3]">
            Current duel
          </h3>
          <span className="truncate font-mono text-[11px] text-[#6A7570] dark:text-[#86948E]">
            SR {matchup.strikeRate.toFixed(0)}
          </span>
        </div>

        <p className="mt-1 truncate text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
          {inn.striker} <span className="font-normal text-[#6A7570] dark:text-[#86948E]">vs</span>{' '}
          {inn.currentBowler}
        </p>

        <dl className="mt-2.5 grid grid-cols-4 gap-2 text-center font-mono tabular-nums">
          <div className="rounded-lg bg-[#F5F6F3] py-1.5 dark:bg-[#0D1412]">
            <dt className="text-[10px] text-[#6A7570] dark:text-[#86948E]">R (B)</dt>
            <dd className="text-xs font-semibold text-[#111815] dark:text-[#F1F5F3]">
              {matchup.runs} ({matchup.balls})
            </dd>
          </div>
          <div className="rounded-lg bg-[#F5F6F3] py-1.5 dark:bg-[#0D1412]">
            <dt className="text-[10px] text-[#6A7570] dark:text-[#86948E]">Dots</dt>
            <dd className="text-xs font-semibold text-[#111815] dark:text-[#F1F5F3]">
              {matchup.dots}
            </dd>
          </div>
          <div className="rounded-lg bg-[#F5F6F3] py-1.5 dark:bg-[#0D1412]">
            <dt className="text-[10px] text-[#6A7570] dark:text-[#86948E]">4s/6s</dt>
            <dd className="text-xs font-semibold text-[#0D6B4B] dark:text-[#34D399]">
              {matchup.fours}/{matchup.sixes}
            </dd>
          </div>
          <div className="rounded-lg bg-[#F5F6F3] py-1.5 dark:bg-[#0D1412]">
            <dt className="text-[10px] text-[#6A7570] dark:text-[#86948E]">Outs</dt>
            <dd className="text-xs font-semibold text-[#B91C1C] dark:text-[#F87171]">
              {matchup.wickets}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
};

interface ScorecardAnalyticsProps {
  inn: InningsScoreboard;
  balls: BallRecord[];
  loopNumber: number;
  maxOvers: number;
}

/**
 * Full analytical breakdown for the Scorecard tab:
 * Manhattan vertical column SVG chart, Phase-by-phase splits, and Partnership timeline.
 */
export const ScorecardAnalytics: React.FC<ScorecardAnalyticsProps> = ({
  inn,
  balls,
  loopNumber,
  maxOvers,
}) => {
  const innBalls = balls.filter(
    (b) => b.loopNumber === loopNumber && b.innings === inn.innings
  );
  const phases = computePhases(innBalls, maxOvers);
  const partnerships = computePartnerships(innBalls, inn);
  const maxPartnership = Math.max(10, ...partnerships.map((p) => p.runs));

  // Manhattan SVG geometry
  const w = 520;
  const h = 180;
  const padL = 32;
  const padR = 14;
  const padT = 22;
  const padB = 26;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const maxOverRuns = Math.max(12, ...inn.overBreakdowns.map((o) => o.runs));
  const yMax = Math.ceil(maxOverRuns / 4) * 4;
  const totalSlots = Math.max(maxOvers, inn.overBreakdowns.length, 1);
  const slotW = innerW / totalSlots;
  const barW = Math.min(44, Math.max(10, slotW * 0.62));

  return (
    <div className="space-y-5">
      {/* Manhattan Column Chart + Phase Splits */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="overflow-hidden rounded-2xl border border-[#E2E5DF] bg-white p-4 sm:p-5 lg:col-span-7 dark:border-[#22302B] dark:bg-[#121A17]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
                Manhattan · Runs per over
              </h3>
              <p className="text-xs text-[#6A7570] dark:text-[#86948E]">
                Red dots mark wicket overs · Amber marks 11+ run overs
              </p>
            </div>
          </div>

          {inn.overBreakdowns.length === 0 ? (
            <p className="mt-6 text-xs text-[#6A7570] dark:text-[#86948E]">No overs started yet.</p>
          ) : (
            <svg
              viewBox={`0 0 ${w} ${h}`}
              className="mt-3 h-auto w-full overflow-hidden"
              role="img"
              aria-label={`Runs per over bar chart for ${inn.battingTeam.name}`}
            >
              {[0, 0.5, 1].map((ratio) => {
                const val = Math.round(yMax * ratio);
                const y = padT + innerH - ratio * innerH;
                return (
                  <g key={ratio}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={w - padR}
                      y2={y}
                      className="stroke-[#E6EAE4] dark:stroke-[#1E2B26]"
                      strokeWidth={1}
                    />
                    <text
                      x={padL - 6}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-[#6A7570] font-mono text-[10px] dark:fill-[#86948E]"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {Array.from({ length: totalSlots }, (_, idx) => {
                const ovNum = idx + 1;
                const data = inn.overBreakdowns.find((o) => o.over === ovNum);
                const cx = padL + idx * slotW + slotW / 2;
                const barH = data ? Math.max(4, (data.runs / yMax) * innerH) : 0;
                const y = padT + innerH - barH;
                const fill = !data
                  ? 'transparent'
                  : data.runs >= 11
                  ? '#B45309'
                  : '#0D6B4B';

                return (
                  <g key={ovNum}>
                    {data && (
                      <>
                        <rect
                          x={cx - barW / 2}
                          y={y}
                          width={barW}
                          height={barH}
                          rx={4}
                          fill={fill}
                        >
                          <title>
                            Over {ovNum}: {data.runs} runs, {data.wickets} wkt
                          </title>
                        </rect>
                        <text
                          x={cx}
                          y={y - 5}
                          textAnchor="middle"
                          className="fill-[#111815] font-mono text-[10px] font-semibold dark:fill-[#F1F5F3]"
                        >
                          {data.runs}
                        </text>
                        {data.wickets > 0 && (
                          <circle
                            cx={cx}
                            cy={Math.max(8, y - 16)}
                            r={4.5}
                            fill="#B91C1C"
                          />
                        )}
                      </>
                    )}
                    <text
                      x={cx}
                      y={h - 8}
                      textAnchor="middle"
                      className="fill-[#6A7570] font-mono text-[10px] dark:fill-[#86948E]"
                    >
                      Ov {ovNum}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </section>

        {/* Phase-by-phase breakdown */}
        <section className="rounded-2xl border border-[#E2E5DF] bg-white p-4 sm:p-5 lg:col-span-5 dark:border-[#22302B] dark:bg-[#121A17]">
          <h3 className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
            Phase breakdown
          </h3>
          <p className="text-xs text-[#6A7570] dark:text-[#86948E]">
            Scoring rate & wickets across innings phases
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#ECEFE9] text-[#6A7570] dark:border-[#1E2A25] dark:text-[#86948E]">
                  <th className="py-2 pr-2 font-medium">Phase</th>
                  <th className="px-2 py-2 text-right font-medium">R/W</th>
                  <th className="px-2 py-2 text-right font-medium">4s/6s</th>
                  <th className="py-2 pl-2 text-right font-medium">RR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFE9] font-mono tabular-nums dark:divide-[#1E2A25]">
                {phases.map((p) => (
                  <tr key={p.label}>
                    <td className="py-2.5 pr-2 font-sans">
                      <div className="font-semibold text-[#111815] dark:text-[#F1F5F3]">{p.label}</div>
                      <div className="text-[11px] text-[#6A7570] dark:text-[#86948E]">{p.rangeLabel}</div>
                    </td>
                    <td className="px-2 py-2.5 text-right font-semibold text-[#111815] dark:text-[#F1F5F3]">
                      {p.legalBalls > 0 ? `${p.runs}/${p.wickets}` : '—'}
                    </td>
                    <td className="px-2 py-2.5 text-right text-[#55605B] dark:text-[#9CA8A3]">
                      {p.legalBalls > 0 ? `${p.fours}/${p.sixes}` : '—'}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-semibold text-[#0D6B4B] dark:text-[#34D399]">
                      {p.legalBalls > 0 ? p.runRate.toFixed(2) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Partnership Timeline */}
      {partnerships.length > 0 && (
        <section className="rounded-2xl border border-[#E2E5DF] bg-white p-4 sm:p-5 dark:border-[#22302B] dark:bg-[#121A17]">
          <h3 className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
            Partnerships · {inn.battingTeam.code}
          </h3>
          <p className="text-xs text-[#6A7570] dark:text-[#86948E]">
            Runs added between wickets in this innings
          </p>

          <ul className="mt-4 space-y-3">
            {partnerships.map((p, idx) => {
              const pct = Math.max(6, Math.round((p.runs / maxPartnership) * 100));
              return (
                <li key={`${p.wicketLabel}-${idx}`} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-[#111815] dark:text-[#F1F5F3]">
                      <span className="font-mono text-[11px] text-[#6A7570] dark:text-[#86948E]">
                        {p.wicketLabel}
                      </span>{' '}
                      · {p.pair}
                      {p.unbroken && (
                        <span className="ml-1.5 text-[11px] font-semibold text-[#0D6B4B] dark:text-[#34D399]">
                          (unbroken)
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-mono font-semibold text-[#111815] tabular-nums dark:text-[#F1F5F3]">
                      {p.runs} ({p.legalBalls})
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFF2ED] dark:bg-[#1C2723]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        p.unbroken
                          ? 'bg-[#0D6B4B] dark:bg-[#22A072]'
                          : 'bg-[#6A8E7F] dark:bg-[#3A6A58]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
};
