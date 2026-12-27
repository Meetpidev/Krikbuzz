import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import {
  LeaderboardEntry,
  MatchScoreboard,
  PredictionBucket,
  PredictionRecord,
  User,
} from '../types';

interface PredictionsPanelProps {
  matchId: string;
  scoreboard: MatchScoreboard;
  user: User | null;
  token: string | null;
  liveLeaderboard: LeaderboardEntry[] | null;
  onRequireAuth: () => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; desc: string }> = [
  { value: '0-5', label: '0–5 runs', desc: 'Quiet over' },
  { value: '6-10', label: '6–10 runs', desc: 'Steady scoring' },
  { value: '11+', label: '11+ runs', desc: 'Big over' },
];

export const PredictionsPanel: React.FC<PredictionsPanelProps> = ({
  matchId,
  scoreboard,
  user,
  token,
  liveLeaderboard,
  onRequireAuth,
}) => {
  const activeInn =
    scoreboard.innings.find((i) => i.innings === scoreboard.activeInnings) ?? scoreboard.innings[0];

  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const targetInnings: 1 | 2 = scoreboard.status === 'innings_break' ? 2 : activeInn.innings;
  const targetOver: number | null =
    scoreboard.status === 'innings_break' ? 1 : activeInn.nextOpenOver;

  useEffect(() => {
    let active = true;
    api
      .getLeaderboard(matchId)
      .then((res) => {
        if (active) setLeaderboard(res.leaderboard);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [matchId]);

  useEffect(() => {
    if (liveLeaderboard) {
      setLeaderboard(liveLeaderboard);
    }
  }, [liveLeaderboard]);

  useEffect(() => {
    if (!token || !user) {
      setMyPredictions([]);
      return;
    }
    let active = true;
    api
      .getMyPredictions(matchId, token)
      .then((res) => {
        if (active) setMyPredictions(res.predictions);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [matchId, token, user, liveLeaderboard]);

  const existingForTarget = myPredictions.find(
    (p) =>
      p.loopNumber === scoreboard.loopNumber &&
      p.innings === targetInnings &&
      p.over === targetOver
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    if (!targetOver) return;

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await api.createPrediction(
        matchId,
        { innings: targetInnings, over: targetOver, bucket: selectedBucket },
        token
      );
      setMyPredictions((prev) => [res.prediction, ...prev]);
      setFeedback({
        kind: 'success',
        text: `Locked in ${selectedBucket} runs for Innings ${targetInnings}, Over ${targetOver}.`,
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Could not save prediction.';
      setFeedback({ kind: 'error', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Prediction Composer */}
      <section className="rounded-2xl border border-[#E2E5DF] bg-white p-5 lg:col-span-6 dark:border-[#22302B] dark:bg-[#121A17]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#111815] dark:text-[#F1F5F3]">
              Predict the next over
            </h2>
            <p className="mt-1 text-xs text-[#55605B] dark:text-[#9CA8A3]">
              10 pts exact bucket · 3 pts adjacent bucket · Locks on ball 1
            </p>
          </div>
          {targetOver && (
            <span className="font-mono text-xs font-semibold text-[#0D6B4B] tabular-nums dark:text-[#34D399]">
              Inn {targetInnings} · Ov {targetOver}
            </span>
          )}
        </div>

        {targetOver === null ? (
          <div className="mt-5 rounded-xl border border-[#E2E5DF] bg-[#F5F6F3] p-4 text-sm text-[#55605B] dark:border-[#22302B] dark:bg-[#0B110F] dark:text-[#9CA8A3]">
            All overs in this innings have started. Predictions reopen when the next innings or match loop begins.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <fieldset disabled={Boolean(existingForTarget) || submitting}>
              <legend className="sr-only">Choose expected runs for over {targetOver}</legend>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {BUCKETS.map((b) => {
                  const isPicked = (existingForTarget?.bucket ?? selectedBucket) === b.value;
                  return (
                    <button
                      key={b.value}
                      type="button"
                      onClick={() => setSelectedBucket(b.value)}
                      className={`flex min-h-[52px] items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] sm:min-h-[68px] sm:flex-col sm:items-start sm:justify-center sm:p-3 dark:focus-visible:ring-[#22A072] ${
                        isPicked
                          ? 'border-[#0D6B4B] bg-[#EFFAF5] text-[#0D6B4B] dark:border-[#22A072] dark:bg-[#132920] dark:text-[#6EE7B7]'
                          : 'border-[#DCE0D9] bg-white text-[#111815] hover:bg-[#F5F6F3] dark:border-[#263530] dark:bg-[#0E1613] dark:text-[#F1F5F3] dark:hover:bg-[#16221D]'
                      }`}
                    >
                      <div className="font-mono text-sm font-semibold tabular-nums">{b.label}</div>
                      <div className="text-[11px] opacity-80 sm:mt-0.5">{b.desc}</div>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {feedback && (
              <p
                role="status"
                className={`text-xs font-medium ${
                  feedback.kind === 'success'
                    ? 'text-[#0D6B4B] dark:text-[#34D399]'
                    : 'text-[#B91C1C] dark:text-[#F87171]'
                }`}
              >
                {feedback.text}
              </p>
            )}

            {existingForTarget ? (
              <div className="rounded-xl bg-[#F0F2ED] px-4 py-3 text-xs font-medium text-[#37413D] dark:bg-[#192420] dark:text-[#C5D0CB]">
                Prediction submitted: <strong className="font-mono">{existingForTarget.bucket}</strong> runs for Inn {targetInnings}, Ov {targetOver}. Scoring updates automatically after 6 legal balls.
              </div>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] w-full rounded-xl bg-[#0D6B4B] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0A543B] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] dark:bg-[#22A072] dark:text-[#07120E] dark:hover:bg-[#34D399]"
              >
                {user
                  ? submitting
                    ? 'Locking prediction…'
                    : `Lock pick: ${selectedBucket} runs`
                  : 'Sign in to submit prediction'}
              </button>
            )}
          </form>
        )}

        {/* Recent personal picks */}
        {user && myPredictions.length > 0 && (
          <div className="mt-6 border-t border-[#ECEFE9] pt-4 dark:border-[#1E2A25]">
            <h3 className="text-xs font-semibold text-[#55605B] dark:text-[#9CA8A3]">
              Your recent predictions
            </h3>
            <ul className="mt-2.5 divide-y divide-[#ECEFE9] text-xs dark:divide-[#1E2A25]">
              {myPredictions.slice(0, 6).map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 py-2 tabular-nums">
                  <span className="text-[#111815] dark:text-[#F1F5F3]">
                    Inn {p.innings}, Ov {p.over} · Pick <strong className="font-mono">{p.bucket}</strong>
                  </span>
                  {p.status === 'open' ? (
                    <span className="text-[#6A7570] dark:text-[#86948E]">Pending</span>
                  ) : (
                    <span
                      className={`font-mono font-semibold ${
                        (p.points ?? 0) === 10
                          ? 'text-[#0D6B4B] dark:text-[#34D399]'
                          : (p.points ?? 0) === 3
                          ? 'text-[#B45309] dark:text-[#FBBF24]'
                          : 'text-[#6A7570] dark:text-[#86948E]'
                      }`}
                    >
                      {p.actualRuns}r ({p.actualBucket}) · +{p.points}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Live Leaderboard */}
      <section className="overflow-hidden rounded-2xl border border-[#E2E5DF] bg-white lg:col-span-6 dark:border-[#22302B] dark:bg-[#121A17]">
        <div className="border-b border-[#E2E5DF] px-5 py-4 dark:border-[#22302B]">
          <h2 className="text-base font-semibold text-[#111815] dark:text-[#F1F5F3]">
            Live leaderboard
          </h2>
          <p className="text-xs text-[#55605B] dark:text-[#9CA8A3]">
            Updated automatically as each over finishes
          </p>
        </div>

        {leaderboard.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-medium text-[#111815] dark:text-[#F1F5F3]">
              No predictions on the board yet
            </p>
            <p className="mt-1 text-xs text-[#55605B] dark:text-[#9CA8A3]">
              Lock your pick for the upcoming over to claim the #1 spot.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#ECEFE9] text-xs font-medium text-[#6A7570] dark:border-[#1E2A25] dark:text-[#86948E]">
                  <th className="px-5 py-2.5">Rank</th>
                  <th className="px-2 py-2.5">Fan</th>
                  <th className="px-2 py-2.5 text-right">Exact</th>
                  <th className="px-2 py-2.5 text-right">Near</th>
                  <th className="px-5 py-2.5 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFE9] dark:divide-[#1E2A25]">
                {leaderboard.map((entry) => {
                  const isMe = user?.id === entry.userId;
                  return (
                    <tr
                      key={entry.userId}
                      className={
                        isMe
                          ? 'bg-[#EFFAF5] dark:bg-[#132920]'
                          : 'hover:bg-[#F8F9F6] dark:hover:bg-[#17211D]'
                      }
                    >
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
                        #{entry.rank}
                      </td>
                      <td className="px-2 py-3 font-medium text-[#111815] dark:text-[#F1F5F3]">
                        {entry.name}
                        {isMe && <span className="ml-1.5 text-xs text-[#0D6B4B] dark:text-[#34D399]">(You)</span>}
                      </td>
                      <td className="px-2 py-3 text-right font-mono text-xs text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
                        {entry.exactHits}
                      </td>
                      <td className="px-2 py-3 text-right font-mono text-xs text-[#55605B] tabular-nums dark:text-[#9CA8A3]">
                        {entry.adjacentHits}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-sm font-semibold text-[#111815] tabular-nums dark:text-[#F1F5F3]">
                        {entry.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
