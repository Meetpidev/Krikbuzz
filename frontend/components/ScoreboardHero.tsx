import React from 'react';
import { Share2 } from 'lucide-react';
import { MatchInfo, MatchScoreboard } from '../types';
import { ConnectionState } from '../hooks/useMatchStream';

interface ScoreboardHeroProps {
  match: MatchInfo;
  scoreboard: MatchScoreboard;
  connection: ConnectionState;
  onlineCount: number;
  lastBallFlash: string | null;
  onShareScore?: () => void;
}

const HERO_IMAGES: Record<string, string> = {
  demo: '/src/assets/images/stadium_hero_night_1797848243746.jpg',
  'rcb-csk-t20': '/src/assets/images/match_day_pitch_1797848245595.jpg',
};

export const ScoreboardHero: React.FC<ScoreboardHeroProps> = ({
  match,
  scoreboard,
  connection,
  onlineCount,
  lastBallFlash,
  onShareScore,
}) => {
  const activeInn =
    scoreboard.innings.find((i) => i.innings === scoreboard.activeInnings) ?? scoreboard.innings[0];
  const prevInn = scoreboard.activeInnings === 2 ? scoreboard.innings.find((i) => i.innings === 1) : null;

  const strikerStats = activeInn?.batters.find((b) => b.name === activeInn.striker);
  const nonStrikerStats = activeInn?.batters.find((b) => b.name === activeInn.nonStriker);
  const bowlerStats = activeInn?.bowlers.find((b) => b.name === activeInn.currentBowler);
  const heroSrc = HERO_IMAGES[match.id] ?? '/src/assets/images/stadium_hero_night_1797848243746.jpg';

  const statusText =
    scoreboard.status === 'completed'
      ? 'Final'
      : scoreboard.status === 'innings_break'
      ? 'Innings Break'
      : connection === 'live'
      ? 'Live'
      : connection === 'reconnecting'
      ? 'Reconnecting'
      : connection === 'offline'
      ? 'Offline Cache'
      : 'Connecting';

  return (
    <section
      aria-label="Live scoreboard"
      className="relative overflow-hidden rounded-2xl border border-[#E2E5DF] bg-[#0B110F] text-white dark:border-[#22302B]"
    >
      {/* Floodlit stadium backdrop with measured dark scrim for 4.5:1+ contrast */}
      <img
        src={heroSrc}
        alt={`${match.venue} stadium pitch`}
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).style.display = 'none';
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-[#080F0C] via-[#080F0C]/82 to-[#080F0C]/55"
      />

      <div className="relative z-10 p-4 sm:p-6 lg:p-7">
        {/* Top unboxed metadata row */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-white/80">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              {connection === 'live' && scoreboard.status === 'live' && (
                <span className="h-2 w-2 rounded-full bg-[#EF4444]" aria-hidden="true" />
              )}
              {statusText}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{match.series}</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden truncate sm:inline">{match.venue}</span>
          </div>
          <div className="flex items-center gap-2 font-mono tabular-nums text-white/75 shrink-0">
            <span>{onlineCount} watching</span>
            <span aria-hidden="true">·</span>
            <span>Ball #{scoreboard.lastSeq}</span>
            {onShareScore && (
              <button
                type="button"
                onClick={onShareScore}
                aria-label="Copy live score summary"
                title="Copy live score summary (C)"
                className="ml-1 inline-flex items-center gap-1 rounded-md border border-white/20 bg-white/10 px-2 py-0.5 font-sans text-[11px] font-medium text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              >
                <Share2 className="h-3 w-3" aria-hidden="true" />
                <span className="hidden sm:inline">Share</span>
              </button>
            )}
          </div>
        </div>

        {/* Main Score Row */}
        <div className="mt-3.5 flex flex-col gap-4 lg:mt-4 lg:flex-row lg:items-end lg:justify-between lg:gap-5">
          <div aria-live="polite" aria-atomic="true" className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                {activeInn.battingTeam.name}
              </h1>
              <span className="text-xs text-white/70 sm:text-sm">vs {activeInn.bowlingTeam.shortName}</span>
            </div>

            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 sm:gap-x-4">
              <div className="font-display text-5xl font-bold leading-none tracking-tight text-white tabular-nums sm:text-6xl lg:text-7xl">
                {activeInn.runs}/{activeInn.wickets}
              </div>
              <div className="font-mono text-base font-medium text-white/90 tabular-nums sm:text-xl">
                ({activeInn.overs} / {match.maxOvers}.0 ov)
              </div>
              {lastBallFlash && (
                <span
                  className={`font-display text-2xl font-bold tracking-wide sm:text-3xl ${
                    lastBallFlash === 'WICKET'
                      ? 'text-[#FCA5A5]'
                      : lastBallFlash === 'SIX'
                      ? 'text-[#FCD34D]'
                      : 'text-[#6EE7B7]'
                  }`}
                >
                  {lastBallFlash}!
                </span>
              )}
            </div>

            {/* Key chase / rate equation */}
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/85 tabular-nums">
              <span>CRR {activeInn.runRate.toFixed(2)}</span>
              {activeInn.target !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Target {activeInn.target}</span>
                  {scoreboard.status !== 'completed' && activeInn.requiredRuns !== null && activeInn.ballsRemaining !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#FDE68A]">
                        Need {activeInn.requiredRuns} off {activeInn.ballsRemaining} ball{activeInn.ballsRemaining === 1 ? '' : 's'}
                      </span>
                      {activeInn.requiredRunRate !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>RRR {activeInn.requiredRunRate.toFixed(2)}</span>
                        </>
                      )}
                    </>
                  )}
                </>
              )}
              {prevInn && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-white/75">
                    {prevInn.battingTeam.code} {prevInn.runs}/{prevInn.wickets} ({prevInn.overs})
                  </span>
                </>
              )}
            </div>
            {scoreboard.resultText && (
              <p className="mt-2 text-sm font-semibold text-[#6EE7B7]">{scoreboard.resultText}</p>
            )}
          </div>

          {/* This Over strip */}
          <div className="flex flex-col items-start gap-2 lg:items-end">
            <span className="text-xs font-medium text-white/75">
              Over {activeInn.currentOver}
            </span>
            <div className="flex flex-wrap items-center gap-1.5" aria-label={`Deliveries in over ${activeInn.currentOver}`}>
              {activeInn.currentOverBalls.length === 0 ? (
                <span className="text-xs text-white/60">Waiting for first ball</span>
              ) : (
                activeInn.currentOverBalls.map((chip) => (
                  <span
                    key={chip.seq}
                    className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-1.5 font-mono text-xs font-semibold tabular-nums ${
                      chip.isWicket
                        ? 'bg-[#B91C1C] text-white'
                        : chip.isSix
                        ? 'bg-[#D97706] text-white'
                        : chip.isFour
                        ? 'bg-[#0D6B4B] text-white'
                        : chip.isExtra
                        ? 'bg-white/25 text-white'
                        : 'bg-white/15 text-white'
                    }`}
                  >
                    {chip.label}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Crease summary strip */}
        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-white/15 pt-4 text-sm sm:grid-cols-3">
          <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:gap-0.5">
            <span className="text-xs text-white/65">On Strike</span>
            <div className="flex items-baseline gap-2">
              <span className="font-semibold text-white">{activeInn.striker}*</span>
              <span className="font-mono text-xs text-white/80 tabular-nums">
                {strikerStats ? `${strikerStats.runs} (${strikerStats.balls})` : '0 (0)'}
              </span>
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:gap-0.5">
            <span className="text-xs text-white/65">Non-Striker</span>
            <div className="flex items-baseline gap-2">
              <span className="font-medium text-white/90">{activeInn.nonStriker}</span>
              <span className="font-mono text-xs text-white/75 tabular-nums">
                {nonStrikerStats ? `${nonStrikerStats.runs} (${nonStrikerStats.balls})` : '0 (0)'}
              </span>
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:gap-0.5">
            <span className="text-xs text-white/65">Bowling</span>
            <div className="flex items-baseline gap-2">
              <span className="font-medium text-white/90">{activeInn.currentBowler}</span>
              <span className="font-mono text-xs text-white/75 tabular-nums">
                {bowlerStats
                  ? `${bowlerStats.wickets}-${bowlerStats.runsConceded} (${bowlerStats.overs})`
                  : '0-0 (0.0)'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
