import React, { useState } from 'react';
import { BallRecord, InningsSummary, MatchScoreboard } from '../types';
import { ScorecardAnalytics } from './MatchAnalytics';
import { WormChart } from './WormChart';

interface ScorecardPanelProps {
  scoreboard: MatchScoreboard;
  summaries: InningsSummary[];
  balls: BallRecord[];
  maxOvers: number;
}

export const ScorecardPanel: React.FC<ScorecardPanelProps> = ({
  scoreboard,
  summaries,
  balls,
  maxOvers,
}) => {
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(scoreboard.activeInnings);
  const inn =
    scoreboard.innings.find((i) => i.innings === selectedInnings) ??
    scoreboard.innings[scoreboard.innings.length - 1];

  const summary = summaries.find((s) => s.innings === inn.innings && s.loopNumber === scoreboard.loopNumber);

  return (
    <div className="space-y-5">
      {/* Innings switcher if 2nd innings exists */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Select innings scorecard"
          className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-[#E9ECE6] p-1 dark:bg-[#16201C]"
        >
          {scoreboard.innings.map((item) => (
            <button
              key={item.innings}
              type="button"
              role="tab"
              aria-selected={inn.innings === item.innings}
              onClick={() => setSelectedInnings(item.innings)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] ${
                inn.innings === item.innings
                  ? 'bg-white text-[#111815] shadow-sm dark:bg-[#0B110F] dark:text-[#F1F5F3]'
                  : 'text-[#55605B] hover:text-[#111815] dark:text-[#9CA8A3] dark:hover:text-[#F1F5F3]'
              }`}
            >
              {item.battingTeam.code} {item.runs}/{item.wickets} ({item.overs})
            </button>
          ))}
        </div>

        <span className="text-xs text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
          Extras {inn.extras.total} (WD {inn.extras.wides}, NB {inn.extras.noBalls}, B {inn.extras.byes}, LB {inn.extras.legByes})
        </span>
      </div>

      {/* G2: Innings AI Summary with 3 highlights */}
      {summary && (
        <article className="rounded-2xl border border-[#D3E5DC] bg-[#EFFAF5] p-4 sm:p-5 dark:border-[#1E4536] dark:bg-[#0F1F18]">
          <p className="text-xs font-semibold text-[#0D6B4B] dark:text-[#34D399]">
            Innings {summary.innings} Summary · {summary.scoreLine}
          </p>
          <h3 className="mt-1 text-base font-semibold text-[#111815] dark:text-[#F1F5F3]">
            {summary.headline}
          </h3>
          <ul className="mt-2.5 space-y-1.5 text-sm text-[#2E3C36] dark:text-[#C5DDD2]">
            {summary.highlights.map((h, i) => (
              <li key={i} className="flex gap-2">
                <span className="font-mono text-xs font-semibold text-[#0D6B4B] dark:text-[#34D399]">
                  0{i + 1}.
                </span>
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </article>
      )}

      {/* Batting Table */}
      <section className="overflow-hidden rounded-2xl border border-[#E2E5DF] bg-white dark:border-[#22302B] dark:bg-[#121A17]">
        <div className="flex items-center justify-between border-b border-[#E2E5DF] px-4 py-3 sm:px-5 dark:border-[#22302B]">
          <h3 className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
            Batting · {inn.battingTeam.name}
          </h3>
          <span className="font-mono text-xs text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
            CRR {inn.runRate.toFixed(2)}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[460px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#ECEFE9] text-xs font-medium text-[#6A7570] dark:border-[#1E2A25] dark:text-[#86948E]">
                <th className="px-4 py-2.5 sm:px-5">Batter</th>
                <th className="px-2 py-2.5 text-right">R</th>
                <th className="px-2 py-2.5 text-right">B</th>
                <th className="px-2 py-2.5 text-right">4s</th>
                <th className="px-2 py-2.5 text-right">6s</th>
                <th className="px-4 py-2.5 text-right sm:px-5">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFE9] dark:divide-[#1E2A25]">
              {inn.batters.map((bat) => (
                <tr key={bat.name} className="hover:bg-[#F8F9F6] dark:hover:bg-[#17211D]">
                  <td className="px-4 py-2.5 sm:px-5">
                    <div className="font-medium text-[#111815] dark:text-[#F1F5F3]">
                      {bat.name}
                      {bat.isOnStrike ? '*' : ''}
                    </div>
                    <div className="text-xs text-[#6A7570] dark:text-[#86948E]">
                      {bat.isOut ? bat.dismissal : bat.atCrease ? 'not out' : 'batting'}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono font-semibold text-[#111815] tabular-nums dark:text-[#F1F5F3]">
                    {bat.runs}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
                    {bat.balls}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
                    {bat.fours}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
                    {bat.sixes}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[#55605B] tabular-nums sm:px-5 dark:text-[#9CA8A3]">
                    {bat.strikeRate.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bowling Table */}
      <section className="overflow-hidden rounded-2xl border border-[#E2E5DF] bg-white dark:border-[#22302B] dark:bg-[#121A17]">
        <div className="border-b border-[#E2E5DF] px-4 py-3 sm:px-5 dark:border-[#22302B]">
          <h3 className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
            Bowling · {inn.bowlingTeam.name}
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[460px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#ECEFE9] text-xs font-medium text-[#6A7570] dark:border-[#1E2A25] dark:text-[#86948E]">
                <th className="px-4 py-2.5 sm:px-5">Bowler</th>
                <th className="px-2 py-2.5 text-right">O</th>
                <th className="px-2 py-2.5 text-right">M</th>
                <th className="px-2 py-2.5 text-right">R</th>
                <th className="px-2 py-2.5 text-right">W</th>
                <th className="px-4 py-2.5 text-right sm:px-5">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFE9] dark:divide-[#1E2A25]">
              {inn.bowlers.map((bowl) => (
                <tr key={bowl.name} className="hover:bg-[#F8F9F6] dark:hover:bg-[#17211D]">
                  <td className="px-4 py-2.5 font-medium text-[#111815] sm:px-5 dark:text-[#F1F5F3]">
                    {bowl.name}
                    {bowl.isCurrent ? '*' : ''}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
                    {bowl.overs}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
                    {bowl.maidens}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
                    {bowl.runsConceded}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono font-semibold text-[#111815] tabular-nums dark:text-[#F1F5F3]">
                    {bowl.wickets}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[#55605B] tabular-nums sm:px-5 dark:text-[#9CA8A3]">
                    {bowl.economy.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Manhattan SVG Chart, Phase Breakdown & Partnerships */}
      <ScorecardAnalytics
        inn={inn}
        balls={balls}
        loopNumber={scoreboard.loopNumber}
        maxOvers={maxOvers}
      />

      {/* Fall of Wickets */}
      <section className="rounded-2xl border border-[#E2E5DF] bg-white p-4 sm:p-5 dark:border-[#22302B] dark:bg-[#121A17]">
        <h3 className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
          Fall of wickets
        </h3>
        {inn.fallOfWickets.length === 0 ? (
          <p className="mt-3 text-xs text-[#6A7570] dark:text-[#86948E]">No wickets fallen yet.</p>
        ) : (
          <ul className="mt-3 grid grid-cols-1 gap-x-6 divide-y divide-[#ECEFE9] text-sm sm:grid-cols-2 sm:divide-y-0 dark:divide-[#1E2A25]">
            {inn.fallOfWickets.map((f) => (
              <li
                key={f.seq}
                className="flex items-baseline justify-between gap-2 py-2 sm:border-b sm:border-[#ECEFE9] dark:sm:border-[#1E2A25]"
              >
                <div className="min-w-0">
                  <span className="font-mono text-xs font-semibold text-[#B91C1C] tabular-nums dark:text-[#F05252]">
                    {f.wicketNumber}-{f.score}
                  </span>{' '}
                  <span className="font-medium text-[#111815] dark:text-[#F1F5F3]">{f.batter}</span>
                  <span className="block text-xs text-[#6A7570] dark:text-[#86948E]">
                    {f.dismissal}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-xs text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
                  {f.overs} ov
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Cumulative Run Worm & Delivery Breakdown */}
      <WormChart scoreboard={scoreboard} balls={balls} maxOvers={maxOvers} />
    </div>
  );
};
