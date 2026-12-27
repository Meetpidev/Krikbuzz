import React, { useMemo, useState } from 'react';
import { BallRecord } from '../types';

interface BallFeedProps {
  balls: BallRecord[];
  isLoading: boolean;
}

type FeedFilter = 'all' | 'boundaries' | 'wickets' | 'extras';

function ballBadgeLabel(ball: BallRecord): string {
  if (ball.isWicket) return ball.extraType === 'NB' ? 'NB+W' : 'W';
  if (ball.extraType === 'WD') return ball.extraRuns > 1 ? `${ball.extraRuns}WD` : 'WD';
  if (ball.extraType === 'NB') return ball.runsOffBat > 0 ? `${ball.runsOffBat}NB` : 'NB';
  if (ball.extraType === 'LB') return `${ball.extraRuns}LB`;
  if (ball.extraType === 'B') return `${ball.extraRuns}B`;
  return String(ball.runsOffBat);
}

function ballHeadline(ball: BallRecord): string {
  const matchup = `${ball.bowler} to ${ball.batter}`;
  if (ball.isWicket) {
    const method = ball.wicketType ? ball.wicketType.replace('_', ' ') : 'out';
    return `${matchup}, OUT (${method})`;
  }
  if (ball.extraType === 'WD') return `${matchup}, wide ball (${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'})`;
  if (ball.extraType === 'NB') {
    return `${matchup}, no ball${ball.runsOffBat > 0 ? ` + ${ball.runsOffBat}` : ''}`;
  }
  if (ball.extraType === 'LB') return `${matchup}, leg bye (${ball.extraRuns})`;
  if (ball.extraType === 'B') return `${matchup}, bye (${ball.extraRuns})`;
  if (ball.runsOffBat === 6) return `${matchup}, SIX runs`;
  if (ball.runsOffBat === 4) return `${matchup}, FOUR runs`;
  if (ball.runsOffBat === 0) return `${matchup}, dot ball`;
  return `${matchup}, ${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'}`;
}

export const BallFeed: React.FC<BallFeedProps> = ({ balls, isLoading }) => {
  const [filter, setFilter] = useState<FeedFilter>('all');

  const filtered = useMemo(() => {
    const ordered = [...balls].sort((a, b) => b.seq - a.seq);
    switch (filter) {
      case 'boundaries':
        return ordered.filter((b) => b.runsOffBat === 4 || b.runsOffBat === 6);
      case 'wickets':
        return ordered.filter((b) => b.isWicket);
      case 'extras':
        return ordered.filter((b) => b.extraType !== null);
      default:
        return ordered;
    }
  }, [balls, filter]);

  return (
    <section
      aria-label="Ball-by-ball commentary"
      className="rounded-2xl border border-[#E2E5DF] bg-white dark:border-[#22302B] dark:bg-[#121A17]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E5DF] px-4 py-3.5 sm:px-5 dark:border-[#22302B]">
        <div>
          <h2 className="text-base font-semibold text-[#111815] dark:text-[#F1F5F3]">
            Ball-by-ball commentary
          </h2>
          <p className="text-xs text-[#55605B] dark:text-[#9CA8A3]">
            Synced in real time · {balls.length} deliveries loaded
          </p>
        </div>

        {/* Interactive segmented filter control */}
        <div
          role="tablist"
          aria-label="Filter deliveries"
          className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-[#F0F2ED] p-1 dark:bg-[#0B110F]"
        >
          {(['all', 'boundaries', 'wickets', 'extras'] as FeedFilter[]).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              onClick={() => setFilter(key)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] dark:focus-visible:ring-[#22A072] ${
                filter === key
                  ? 'bg-white text-[#111815] shadow-sm dark:bg-[#1A2622] dark:text-[#F1F5F3]'
                  : 'text-[#55605B] hover:text-[#111815] dark:text-[#9CA8A3] dark:hover:text-[#F1F5F3]'
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      {isLoading && balls.length === 0 ? (
        <div className="space-y-4 p-5" aria-busy="true" aria-label="Loading deliveries">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="flex items-start gap-3 animate-pulse">
              <div className="h-9 w-9 shrink-0 rounded-full bg-[#E6EAE4] dark:bg-[#1F2C27]" />
              <div className="flex-1 space-y-2 pt-0.5">
                <div className="h-3.5 w-1/2 rounded bg-[#E6EAE4] dark:bg-[#1F2C27]" />
                <div className="h-3 w-4/5 rounded bg-[#EFF2ED] dark:bg-[#19231F]" />
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="text-sm font-medium text-[#111815] dark:text-[#F1F5F3]">
            {filter === 'all' ? 'Waiting for the first delivery…' : `No ${filter} recorded yet.`}
          </p>
          <p className="mt-1 text-xs text-[#55605B] dark:text-[#9CA8A3]">
            New balls appear automatically as soon as they are bowled.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-[#ECEFE9] dark:divide-[#1E2A25]" role="list">
          {filtered.slice(0, 40).map((ball) => {
            const label = ballBadgeLabel(ball);
            const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
            return (
              <li
                key={ball.seq}
                className="flex items-start gap-3.5 px-4 py-3.5 transition-colors hover:bg-[#F8F9F6] sm:px-5 dark:hover:bg-[#17211D]"
              >
                <div className="flex w-11 shrink-0 flex-col items-center gap-1 pt-0.5">
                  <span
                    className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-1.5 font-mono text-xs font-semibold tabular-nums ${
                      ball.isWicket
                        ? 'bg-[#B91C1C] text-white'
                        : ball.runsOffBat === 6
                        ? 'bg-[#B45309] text-white'
                        : ball.runsOffBat === 4
                        ? 'bg-[#0D6B4B] text-white dark:bg-[#22A072] dark:text-[#07120E]'
                        : ball.extraType !== null
                        ? 'bg-[#EAECE7] text-[#37413D] dark:bg-[#24322D] dark:text-[#D1DBD6]'
                        : 'bg-[#F0F2ED] text-[#111815] dark:bg-[#1B2622] dark:text-[#E2E8E5]'
                    }`}
                  >
                    {label}
                  </span>
                  <span className="font-mono text-[11px] text-[#6A7570] tabular-nums dark:text-[#86948E]">
                    {overLabel}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
                      {ballHeadline(ball)}
                    </p>
                    <span className="font-mono text-[11px] text-[#6A7570] tabular-nums dark:text-[#86948E]">
                      Inn {ball.innings} · #{ball.seq}
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-[#434F4A] dark:text-[#C5D0CB]">
                    {ball.commentary ? (
                      ball.commentary
                    ) : ball.commentaryStatus === 'pending' ? (
                      <span className="text-xs text-[#6A7570] dark:text-[#86948E]">
                        Generating commentary line…
                      </span>
                    ) : (
                      <span className="text-xs text-[#6A7570] dark:text-[#86948E]">
                        {ball.isWicket
                          ? `${ball.batter} departs off ${ball.bowler}.`
                          : `${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} added to the total.`}
                      </span>
                    )}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
