import React from 'react';
import { BallRecord, MatchScoreboard } from '../types';

interface WormChartProps {
  scoreboard: MatchScoreboard;
  balls: BallRecord[];
  maxOvers: number;
}

/**
 * Cumulative run progression worm chart comparing Innings 1 and Innings 2,
 * paired with a compact scoring distribution breakdown (0s, 1s, 2s, 3s, 4s, 6s, extras).
 */
export const WormChart: React.FC<WormChartProps> = ({ scoreboard, balls, maxOvers }) => {
  const width = 560;
  const height = 190;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const series = scoreboard.innings.map((inn) => {
    let cumulative = 0;
    const points: Array<{ over: number; runs: number; wicket: boolean }> = [{ over: 0, runs: 0, wicket: false }];
    for (const o of inn.overBreakdowns) {
      cumulative += o.runs;
      points.push({ over: o.over, runs: cumulative, wicket: o.wickets > 0 });
    }
    return {
      innings: inn.innings,
      code: inn.battingTeam.code,
      color: inn.innings === 1 ? '#0D6B4B' : '#B45309',
      points,
    };
  });

  const maxRuns = Math.max(
    40,
    ...series.flatMap((s) => s.points.map((p) => p.runs))
  );
  const roundedMax = Math.ceil(maxRuns / 20) * 20;

  const xFor = (over: number) => padL + (over / Math.max(1, maxOvers)) * innerW;
  const yFor = (runs: number) => padT + innerH - (runs / roundedMax) * innerH;

  // Shot outcome distribution for the active innings
  const activeInnBalls = balls.filter(
    (b) => b.loopNumber === scoreboard.loopNumber && b.innings === scoreboard.activeInnings
  );
  const dist = [
    { label: '0s', count: activeInnBalls.filter((b) => b.totalRuns === 0 && !b.isWicket).length, tone: 'bg-[#CBD2C9] dark:bg-[#33443E]' },
    { label: '1s', count: activeInnBalls.filter((b) => b.runsOffBat === 1 && !b.extraType).length, tone: 'bg-[#6B9F89] dark:bg-[#2F7A5E]' },
    { label: '2s/3s', count: activeInnBalls.filter((b) => (b.runsOffBat === 2 || b.runsOffBat === 3) && !b.extraType).length, tone: 'bg-[#2C7D60] dark:bg-[#25946B]' },
    { label: '4s', count: activeInnBalls.filter((b) => b.runsOffBat === 4).length, tone: 'bg-[#0D6B4B] dark:bg-[#22A072]' },
    { label: '6s', count: activeInnBalls.filter((b) => b.runsOffBat === 6).length, tone: 'bg-[#B45309] dark:bg-[#D97706]' },
    { label: 'Ext', count: activeInnBalls.filter((b) => b.extraType !== null).length, tone: 'bg-[#6A7570] dark:bg-[#6E7D77]' },
  ];
  const totalDist = Math.max(1, dist.reduce((acc, d) => acc + d.count, 0));

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <section className="overflow-hidden rounded-2xl border border-[#E2E5DF] bg-white p-4 sm:p-5 lg:col-span-7 dark:border-[#22302B] dark:bg-[#121A17]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
            Cumulative run worm
          </h3>
          <div className="flex items-center gap-4 text-xs font-medium">
            {series.map((s) => (
              <span key={s.innings} className="inline-flex items-center gap-1.5 text-[#37413D] dark:text-[#C5D0CB]">
                <span className="h-2 w-4 rounded-sm" style={{ backgroundColor: s.color }} />
                {s.code} (Inn {s.innings})
              </span>
            ))}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="mt-3 h-auto w-full overflow-hidden"
          role="img"
          aria-label="Cumulative runs comparison chart by over"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const val = Math.round(roundedMax * ratio);
            const y = yFor(val);
            return (
              <g key={ratio}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  className="stroke-[#E6EAE4] dark:stroke-[#1E2B26]"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-[#6A7570] font-mono text-[10px] dark:fill-[#86948E]"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {Array.from({ length: maxOvers + 1 }, (_, i) => i)
            .filter((ov) => maxOvers <= 6 || ov === 0 || ov === maxOvers || ov % Math.ceil(maxOvers / 5) === 0)
            .map((ov) => (
              <text
                key={ov}
                x={xFor(ov)}
                y={height - 8}
                textAnchor="middle"
                className="fill-[#6A7570] font-mono text-[10px] dark:fill-[#86948E]"
              >
                {ov === 0 ? '0' : `Ov ${ov}`}
              </text>
            ))}

          {series.map((s) => {
            const pathD = s.points
              .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xFor(p.over)} ${yFor(p.runs)}`)
              .join(' ');
            return (
              <g key={s.innings}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {s.points.slice(1).map((p) => (
                  <circle
                    key={`${s.innings}-${p.over}`}
                    cx={xFor(p.over)}
                    cy={yFor(p.runs)}
                    r={p.wicket ? 5 : 3.5}
                    fill={p.wicket ? '#B91C1C' : s.color}
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                  />
                ))}
              </g>
            );
          })}
        </svg>
        <p className="mt-1 text-[11px] text-[#6A7570] dark:text-[#86948E]">
          Red dots mark overs containing at least one wicket.
        </p>
      </section>

      <section className="rounded-2xl border border-[#E2E5DF] bg-white p-4 sm:p-5 lg:col-span-5 dark:border-[#22302B] dark:bg-[#121A17]">
        <h3 className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
          Scoring distribution
        </h3>
        <p className="mt-0.5 text-xs text-[#6A7570] dark:text-[#86948E]">
          Active innings delivery breakdown
        </p>

        <div className="mt-4 flex h-3 w-full overflow-hidden rounded-full bg-[#ECEFE9] dark:bg-[#1C2723]">
          {dist.map((item) => (
            <div
              key={item.label}
              className={`h-full transition-all duration-300 ${item.tone}`}
              style={{ width: `${(item.count / totalDist) * 100}%` }}
              title={`${item.label}: ${item.count}`}
            />
          ))}
        </div>

        <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
          {dist.map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-[#ECEFE9] bg-[#FAFBF9] py-2.5 dark:border-[#1E2A25] dark:bg-[#0D1412]"
            >
              <dt className="text-[11px] font-medium text-[#6A7570] dark:text-[#86948E]">
                {item.label}
              </dt>
              <dd className="mt-0.5 font-mono text-base font-semibold text-[#111815] tabular-nums dark:text-[#F1F5F3]">
                {item.count}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
};
