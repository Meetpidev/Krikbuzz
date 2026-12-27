import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ClipboardList,
  Keyboard,
  MessageSquare,
  Moon,
  Sun,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, loadOfflineSnapshot, saveOfflineSnapshot } from './api';
import { AdminSimControls } from './components/AdminSimControls';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AuthModal } from './components/AuthModal';
import { BallFeed } from './components/BallFeed';
import { FanChatPanel } from './components/FanChatPanel';
import { Header } from './components/Header';
import { LiveMomentumStrip } from './components/MatchAnalytics';
import { MatchInsights } from './components/MatchInsights';
import { PredictionsPanel } from './components/PredictionsPanel';
import {
  OfflineIndicator,
  PWAInstallButton,
  WicketAlertsToggle,
} from './components/PWAControls';
import { ScoreboardHero } from './components/ScoreboardHero';
import { ScorecardPanel } from './components/ScorecardPanel';
import { ShortcutsModal } from './components/ShortcutsModal';
import { useMatchStream } from './hooks/useMatchStream';
import { useTheme } from './hooks/useTheme';
import { AppTab, BallRecord, MatchInfo, MatchScoreboard, User } from './types';
import {
  buildThreeBallSummary,
  isSpeechSupported,
  speakCommentary,
  stopCommentary,
  warmUpVoices,
} from './utils/speech';

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<AppTab>('live');
  const [matches, setMatches] = useState<MatchInfo[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');
  const [loadingMatches, setLoadingMatches] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [simRunning, setSimRunning] = useState<boolean>(true);

  // Auth held cleanly in React memory (never persisted to localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Wicket push notifications, spoken commentary, & shortcuts modal
  const [wicketAlerts, setWicketAlerts] = useState(false);
  const [audioCommentary, setAudioCommentary] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const lastSpokenSeqRef = React.useRef<number>(0);
  const spokenMatchIdRef = React.useRef(selectedMatchId);
  const spokenBallGroupRef = React.useRef<BallRecord[]>([]);
  const seenMilestonesRef = React.useRef<Set<string>>(new Set());

  const showToast = useCallback((text: string) => {
    setToast(text);
    setTimeout(() => setToast((curr) => (curr === text ? null : curr)), 4000);
  }, []);

  const handleWicketEvent = useCallback(
    (ball: BallRecord, sb: MatchScoreboard) => {
      const inn = sb.innings.find((i) => i.innings === ball.innings);
      const summary = `WICKET! ${ball.batter} out (${ball.wicketType?.replace('_', ' ') || 'out'}) · ${inn?.battingTeam.code ?? ''} ${inn?.runs ?? 0}/${inn?.wickets ?? 0}`;
      showToast(summary);

      if (wicketAlerts && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification('Krikbuzz Live — Wicket!', {
            body: summary,
            icon: '/pwa-192x192.png',
          });
        } catch {
          // Ignore notification errors in restricted iframes
        }
      }
    },
    [wicketAlerts, showToast]
  );

  const handleScoredOver = useCallback(
    (innings: 1 | 2, over: number, actualRuns: number) => {
      showToast(`Innings ${innings}, Over ${over} complete (${actualRuns} runs) — predictions scored!`);
    },
    [showToast]
  );

  const stream = useMatchStream(selectedMatchId, {
    onWicket: handleWicketEvent,
    onScoredOver: handleScoredOver,
  });

  // Initial fetch of match list & selected match hydration (with offline fallback)
  useEffect(() => {
    let active = true;
    setLoadingMatches(true);
    setLoadError(null);

    api
      .listMatches()
      .then((res) => {
        if (!active) return;
        setMatches(res.matches);
        const current = res.matches.find((m) => m.id === selectedMatchId) ?? res.matches[0];
        if (current) {
          setSimRunning(Boolean(current.simulatorRunning ?? true));
          if (!stream.scoreboard) {
            stream.setScoreboard(current.scoreboard);
          }
          saveOfflineSnapshot(current.id, current, current.scoreboard);
        }
      })
      .catch(() => {
        if (!active) return;
        const cached = loadOfflineSnapshot(selectedMatchId);
        if (cached) {
          setMatches([cached.match]);
          stream.setScoreboard(cached.scoreboard);
          setLoadError(null);
        } else {
          setLoadError('Could not load live matches. Check your connection and retry.');
        }
      })
      .finally(() => {
        if (active) setLoadingMatches(false);
      });

    return () => {
      active = false;
    };
  }, [selectedMatchId]);

  // Hydrate initial ball history, fan poll, and reactions over REST
  useEffect(() => {
    let active = true;
    api
      .getBalls(selectedMatchId, 0)
      .then((res) => {
        if (!active) return;
        stream.setBalls((prev) => {
          const map = new Map<number, BallRecord>();
          for (const b of res.balls) map.set(b.seq, b);
          for (const b of prev) map.set(b.seq, b);
          return Array.from(map.values()).sort((a, b) => a.seq - b.seq).slice(-120);
        });
      })
      .catch(() => {});
    api
      .getPoll(selectedMatchId)
      .then((res) => {
        if (active) stream.setPoll(res.poll);
      })
      .catch(() => {});
    api
      .getReactions(selectedMatchId)
      .then((res) => {
        if (active) stream.setReactions(res.reactions);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedMatchId]);

  // Warm up browser speech synthesis voices on mount for reliable audio commentary
  useEffect(() => {
    warmUpVoices();
  }, []);

  // Speak one short recap after every three new deliveries.
  useEffect(() => {
    const latest = [...stream.balls].sort((a, b) => b.seq - a.seq)[0];
    if (spokenMatchIdRef.current !== selectedMatchId) {
      spokenMatchIdRef.current = selectedMatchId;
      lastSpokenSeqRef.current = latest?.seq ?? 0;
      spokenBallGroupRef.current = [];
      return;
    }
    if (!audioCommentary || !isSpeechSupported()) return;
    const newBalls = stream.balls
      .filter((ball) => ball.seq > lastSpokenSeqRef.current)
      .sort((a, b) => a.seq - b.seq);
    for (const ball of newBalls) {
      lastSpokenSeqRef.current = ball.seq;
      spokenBallGroupRef.current.push(ball);
      if (spokenBallGroupRef.current.length === 3) {
        speakCommentary(buildThreeBallSummary(spokenBallGroupRef.current), false);
        spokenBallGroupRef.current = [];
      }
    }
  }, [audioCommentary, selectedMatchId, stream.balls]);

  // Persist latest live scoreboard for offline PWA reading
  const activeMatch = matches.find((m) => m.id === selectedMatchId) ?? matches[0] ?? null;
  const activeScoreboard = stream.scoreboard ?? activeMatch?.scoreboard ?? null;

  useEffect(() => {
    if (activeMatch && activeScoreboard) {
      saveOfflineSnapshot(activeMatch.id, activeMatch, activeScoreboard);
    }
  }, [activeMatch, activeScoreboard]);

  const toggleWicketAlerts = async () => {
    if (wicketAlerts) {
      setWicketAlerts(false);
      showToast('Wicket alerts turned off.');
      return;
    }
    if (typeof Notification === 'undefined') {
      setWicketAlerts(true);
      showToast('In-app wicket banners enabled.');
      return;
    }
    try {
      const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      setWicketAlerts(true);
      showToast(perm === 'granted' ? 'Push & in-app wicket alerts enabled.' : 'In-app wicket banners enabled.');
    } catch {
      setWicketAlerts(true);
      showToast('In-app wicket banners enabled.');
    }
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    showToast('Signed out.');
  };

  const activeInn =
    activeScoreboard?.innings.find((i) => i.innings === activeScoreboard.activeInnings) ??
    activeScoreboard?.innings[0];

  // Toggle audio commentary cleanly inside click gesture or keyboard shortcut
  const toggleAudioCommentary = useCallback(() => {
    if (!isSpeechSupported()) {
      showToast('Voice commentary is not supported in this browser.');
      return;
    }
    setAudioCommentary((prev) => {
      const next = !prev;
      if (!next) {
        stopCommentary();
        showToast('Audio commentary muted.');
        return false;
      }
      const latestSeq = stream.balls.reduce((max, ball) => Math.max(max, ball.seq), 0);
      lastSpokenSeqRef.current = latestSeq;
      spokenBallGroupRef.current = [];
      showToast('Audio recaps enabled - one short update every three balls.');
      return true;
    });
  }, [stream.balls, showToast]);

  // Copy a clean shareable live score snapshot to clipboard
  const handleShareScore = useCallback(async () => {
    if (!activeMatch || !activeScoreboard || !activeInn) return;
    const chasePart =
      activeInn.target !== null && activeInn.requiredRuns !== null && activeInn.requiredRuns > 0
        ? ` | Target ${activeInn.target} (need ${activeInn.requiredRuns} off ${activeInn.ballsRemaining ?? 0})`
        : '';
    const summary = `${activeMatch.title}: ${activeInn.battingTeam.code} ${activeInn.runs}/${activeInn.wickets} (${activeInn.overs} ov, CRR ${activeInn.runRate.toFixed(2)})${chasePart}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
        showToast('Live score copied to clipboard.');
      } else {
        showToast(summary);
      }
    } catch {
      showToast(summary);
    }
  }, [activeMatch, activeScoreboard, activeInn, showToast]);

  // Detect live batting, bowling, and team milestones (fires once per loop)
  useEffect(() => {
    if (!activeScoreboard || !activeInn) return;
    const loopKey = `${activeScoreboard.matchId}:L${activeScoreboard.loopNumber}:I${activeInn.innings}`;
    const announce = (id: string, message: string) => {
      const fullKey = `${loopKey}:${id}`;
      if (seenMilestonesRef.current.has(fullKey)) return;
      seenMilestonesRef.current.add(fullKey);
      showToast(message);
    };

    for (const mark of [50, 100, 150]) {
      if (activeInn.runs >= mark) {
        announce(`team-${mark}`, `Milestone: ${activeInn.battingTeam.shortName} passes ${mark} runs!`);
      }
    }
    for (const bat of activeInn.batters) {
      if (bat.runs >= 100) {
        announce(`bat-${bat.name}-100`, `Century! ${bat.name} reaches ${bat.runs} (${bat.balls}).`);
      } else if (bat.runs >= 50) {
        announce(`bat-${bat.name}-50`, `Half-century! ${bat.name} moves to ${bat.runs} (${bat.balls}).`);
      }
    }
    for (const bowl of activeInn.bowlers) {
      if (bowl.wickets >= 5) {
        announce(`bowl-${bowl.name}-5`, `Five-for! ${bowl.name} has ${bowl.wickets}-${bowl.runsConceded}.`);
      } else if (bowl.wickets >= 3) {
        announce(`bowl-${bowl.name}-3`, `Hot spell: ${bowl.name} claims ${bowl.wickets}-${bowl.runsConceded}!`);
      }
    }
  }, [activeScoreboard, activeInn, showToast]);

  // Global keyboard shortcuts (ignored when typing inside inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.key === '1') setActiveTab('live');
      else if (e.key === '2') setActiveTab('scorecard');
      else if (e.key === '3') setActiveTab('predict');
      else if (e.key === '4') setActiveTab('chat');
      else if (e.key.toLowerCase() === 'm') toggleAudioCommentary();
      else if (e.key.toLowerCase() === 'd') toggleTheme();
      else if (e.key.toLowerCase() === 'c') void handleShareScore();
      else if (e.key === '?') setShortcutsOpen((open) => !open);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleAudioCommentary, toggleTheme, handleShareScore]);

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F5F6F3] text-[#111815] transition-colors dark:bg-[#0B110F] dark:text-[#F1F5F3]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-[#0D6B4B] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to match content
      </a>

      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
      />

      <main
        id="main-content"
        className="mx-auto max-w-7xl px-3.5 pt-3.5 pb-24 sm:px-6 sm:pt-4 lg:pb-12"
      >
        {/* Match Toolbar: scrollable match tabs + crisp single-line action controls */}
        <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div
            className="flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0"
            role="tablist"
            aria-label="Select live match"
          >
            {matches.map((m) => {
              const selected = m.id === selectedMatchId;
              const inn =
                m.scoreboard?.innings?.find((i) => i.innings === m.scoreboard.activeInnings) ??
                m.scoreboard?.innings?.[0];
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setSelectedMatchId(m.id)}
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] ${
                    selected
                      ? 'border-[#0D6B4B] bg-[#0D6B4B] text-white dark:border-[#22A072] dark:bg-[#22A072] dark:text-[#07120E]'
                      : 'border-[#D4D9D2] bg-white text-[#2E3834] hover:bg-[#EAECE7] dark:border-[#263530] dark:bg-[#121A17] dark:text-[#C5D0CB] dark:hover:bg-[#1A2622]'
                  }`}
                >
                  {m.title}
                  {inn ? ` · ${inn.runs}/${inn.wickets}` : ''}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:shrink-0">
            <button
              type="button"
              onClick={toggleAudioCommentary}
              aria-pressed={audioCommentary}
              title={audioCommentary ? 'Mute three-ball audio recaps (M)' : 'Hear a short recap every three balls (M)'}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                audioCommentary
                  ? 'border-[#0D6B4B] bg-[#EFFAF5] text-[#0D6B4B] dark:border-[#22A072] dark:bg-[#132920] dark:text-[#6EE7B7]'
                  : 'border-[#D4D9D2] bg-white text-[#37413D] hover:bg-[#F0F2ED] dark:border-[#2C3C36] dark:bg-[#121A17] dark:text-[#D1DBD6]'
              }`}
            >
              {audioCommentary ? <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> : <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{audioCommentary ? 'Audio On' : 'Audio'}</span>
            </button>
            <WicketAlertsToggle enabled={wicketAlerts} onToggle={() => void toggleWicketAlerts()} />
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="hidden h-9 w-9 items-center justify-center rounded-lg border border-[#D4D9D2] bg-white text-[#37413D] transition-colors hover:bg-[#EAECE7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] md:inline-flex dark:border-[#263530] dark:bg-[#121A17] dark:text-[#D1DBD6] dark:hover:bg-[#1C2824]"
            >
              <Keyboard className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title="Toggle theme (D)"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#D4D9D2] bg-white text-[#37413D] transition-colors hover:bg-[#EAECE7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] dark:border-[#263530] dark:bg-[#121A17] dark:text-[#D1DBD6] dark:hover:bg-[#1C2824]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Error banner */}
        {loadError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B] dark:border-[#F05252]/30 dark:bg-[#2A1212] dark:text-[#FCA5A5]"
          >
            {loadError}
          </div>
        )}

        {/* Loading skeleton */}
        {loadingMatches && !activeScoreboard ? (
          <div className="h-64 animate-pulse rounded-2xl bg-[#E4E8E1] dark:bg-[#16201C]" aria-busy="true" />
        ) : activeMatch && activeScoreboard ? (
          <div className="space-y-5">
            {/* Hero Scoreboard */}
            <ScoreboardHero
              match={activeMatch}
              scoreboard={activeScoreboard}
              connection={stream.connection}
              onlineCount={stream.onlineCount}
              lastBallFlash={stream.lastBallFlash}
              onShareScore={() => void handleShareScore()}
            />

            {/* Admin-only Simulator Controls */}
            {user?.role === 'admin' && token && (
              <AdminSimControls
                matchId={activeMatch.id}
                token={token}
                isRunning={simRunning}
                onRunningChange={setSimRunning}
              />
            )}

            {/* Main Desktop 12-Col Layout */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
              {/* Primary Match Column */}
              <div className="space-y-5 lg:col-span-8">
                {activeTab === 'live' && (
                  <>
                    {/* Compact Match Highlights Strip */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                      <div className="rounded-2xl border border-[#E2E5DF] bg-white p-3.5 sm:p-4 dark:border-[#22302B] dark:bg-[#121A17]">
                        <p className="text-[11px] font-medium text-[#6A7570] sm:text-xs dark:text-[#86948E]">Top scorer</p>
                        <p className="mt-1 truncate text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
                          {activeScoreboard.topScorer?.name ?? '—'}
                        </p>
                        <p className="mt-0.5 font-mono text-xs text-[#0D6B4B] tabular-nums dark:text-[#34D399]">
                          {activeScoreboard.topScorer
                            ? `${activeScoreboard.topScorer.runs} (${activeScoreboard.topScorer.balls}) · ${activeScoreboard.topScorer.teamCode}`
                            : 'Awaiting runs'}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-[#E2E5DF] bg-white p-3.5 sm:p-4 dark:border-[#22302B] dark:bg-[#121A17]">
                        <p className="text-[11px] font-medium text-[#6A7570] sm:text-xs dark:text-[#86948E]">Top wicket-taker</p>
                        <p className="mt-1 truncate text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
                          {activeScoreboard.topWicketTaker?.name ?? '—'}
                        </p>
                        <p className="mt-0.5 font-mono text-xs text-[#B91C1C] tabular-nums dark:text-[#F05252]">
                          {activeScoreboard.topWicketTaker
                            ? `${activeScoreboard.topWicketTaker.wickets}-${activeScoreboard.topWicketTaker.runsConceded} · ${activeScoreboard.topWicketTaker.teamCode}`
                            : 'No wickets yet'}
                        </p>
                      </div>
                      <div className="relative col-span-2 overflow-hidden rounded-2xl border border-[#E2E5DF] bg-[#111815] p-3.5 text-white sm:col-span-1 sm:p-4 dark:border-[#22302B]">
                        <img
                          src="/src/assets/images/cricket_ball_seam_1797848243788.jpg"
                          alt="Crimson leather cricket ball"
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 h-full w-full object-cover opacity-40"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                        />
                        <div className="relative z-10">
                          <p className="text-xs text-white/75">Next over pick</p>
                          <p className="mt-1 text-sm font-semibold text-white">
                            {activeInn?.nextOpenOver
                              ? `Inn ${activeInn.innings} · Over ${activeInn.nextOpenOver}`
                              : 'All overs started'}
                          </p>
                          <button
                            type="button"
                            onClick={() => setActiveTab('predict')}
                            className="mt-0.5 text-xs font-semibold text-[#6EE7B7] underline-offset-2 hover:underline"
                          >
                            {activeInn?.nextOpenOver ? 'Predict runs â†’' : 'View leaderboard â†’'}
                          </button>
                        </div>
                      </div>
                    </div>

                    <LiveMomentumStrip
                      scoreboard={activeScoreboard}
                      balls={stream.balls}
                      maxOvers={activeMatch.maxOvers}
                    />

                    <MatchInsights
                      matchId={activeMatch.id}
                      scoreboard={activeScoreboard}
                      balls={stream.balls}
                      poll={stream.poll}
                      reactions={stream.reactions}
                      latestReaction={stream.latestReaction}
                      token={token}
                      onPollUpdate={stream.setPoll}
                      onReactionsUpdate={stream.setReactions}
                    />

                    <BallFeed balls={stream.balls} isLoading={loadingMatches} />

                    {/* Accessible Ask the Match on mobile and tablet directly from Home */}
                    <div className="lg:hidden">
                      <AskMatchPanel matchId={activeMatch.id} />
                    </div>
                  </>
                )}

                {activeTab === 'scorecard' && (
                  <ScorecardPanel
                    scoreboard={activeScoreboard}
                    summaries={stream.summaries}
                    balls={stream.balls}
                    maxOvers={activeMatch.maxOvers}
                  />
                )}

                {activeTab === 'predict' && (
                  <PredictionsPanel
                    matchId={activeMatch.id}
                    scoreboard={activeScoreboard}
                    user={user}
                    token={token}
                    liveLeaderboard={stream.leaderboard}
                    onRequireAuth={() => setAuthModalOpen(true)}
                  />
                )}

                {activeTab === 'chat' && (
                  <div className="space-y-5">
                    <FanChatPanel
                      matchId={activeMatch.id}
                      messages={stream.chatMessages}
                      onMessageSent={stream.appendChatMessage}
                      user={user}
                      token={token}
                      onRequireAuth={() => setAuthModalOpen(true)}
                    />
                    <div className="lg:hidden">
                      <AskMatchPanel matchId={activeMatch.id} />
                    </div>
                  </div>
                )}
              </div>

              {/* Persistent Desktop Side Rail: Ask the Match + Fan Chat */}
              <aside className="hidden space-y-5 lg:col-span-4 lg:sticky lg:top-[72px] lg:block">
                <AskMatchPanel matchId={activeMatch.id} />
                {activeTab !== 'chat' && (
                  <FanChatPanel
                    matchId={activeMatch.id}
                    messages={stream.chatMessages}
                    onMessageSent={stream.appendChatMessage}
                    user={user}
                    token={token}
                    onRequireAuth={() => setAuthModalOpen(true)}
                    compact
                  />
                )}
              </aside>
            </div>
          </div>
        ) : null}
      </main>

      {/* Mobile Bottom Navigation Bar (thumb-zone ergonomics, <= 64px height) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed right-0 bottom-0 left-0 z-40 grid h-16 grid-cols-4 border-t border-[#E2E5DF] bg-white/95 backdrop-blur-md md:hidden dark:border-[#22302B] dark:bg-[#0B110F]/95"
      >
        {(
          [
            { id: 'live', label: 'Live', Icon: Activity },
            { id: 'scorecard', label: 'Score', Icon: ClipboardList },
            { id: 'predict', label: 'Predict', Icon: Trophy },
            { id: 'chat', label: 'Chat', Icon: MessageSquare },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                active
                  ? 'text-[#0D6B4B] dark:text-[#34D399]'
                  : 'text-[#55605B] dark:text-[#9CA8A3]'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 rounded-xl border border-[#22302B] bg-[#111815] px-4 py-2.5 text-center text-xs font-medium text-white shadow-xl lg:bottom-6"
        >
          {toast}
        </div>
      )}

      <OfflineIndicator />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(newToken, newUser) => {
          setToken(newToken);
          setUser(newUser);
          showToast(`Welcome, ${newUser.name}!`);
        }}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
