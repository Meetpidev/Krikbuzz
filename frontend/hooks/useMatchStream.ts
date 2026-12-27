import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BallRecord,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchPollState,
  MatchScoreboard,
  ReactionKey,
} from '../types';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface StreamCallbacks {
  onWicket?: (ball: BallRecord, scoreboard: MatchScoreboard) => void;
  onScoredOver?: (innings: 1 | 2, over: number, actualRuns: number) => void;
}

export function useMatchStream(matchId: string, callbacks?: StreamCallbacks) {
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [scoreboard, setScoreboard] = useState<MatchScoreboard | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[] | null>(null);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [onlineCount, setOnlineCount] = useState<number>(1);
  const [lastBallFlash, setLastBallFlash] = useState<string | null>(null);
  const [poll, setPoll] = useState<MatchPollState | null>(null);
  const [reactions, setReactions] = useState<Record<ReactionKey, number>>({
    fire: 0,
    clap: 0,
    wicket: 0,
    tense: 0,
  });
  const [latestReaction, setLatestReaction] = useState<ReactionKey | null>(null);

  const lastSeqRef = useRef<number>(0);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const mergeBall = useCallback((incoming: BallRecord) => {
    setBalls((prev) => {
      if (prev.some((b) => b.seq === incoming.seq)) return prev;
      const next = [...prev, incoming].sort((a, b) => a.seq - b.seq);
      return next.slice(-120);
    });
    if (incoming.seq > lastSeqRef.current) {
      lastSeqRef.current = incoming.seq;
    }
  }, []);

  useEffect(() => {
    setBalls([]);
    setChatMessages([]);
    setSummaries([]);
    setLeaderboard(null);
    setScoreboard(null);
    lastSeqRef.current = 0;

    let cancelled = false;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryCount = 0;
    let flashTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (cancelled) return;
      if (!navigator.onLine) {
        setConnection('offline');
        retryTimer = setTimeout(connect, 2500);
        return;
      }

      setConnection(retryCount === 0 ? 'connecting' : 'reconnecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;

      try {
        ws = new WebSocket(url);
      } catch {
        setConnection('offline');
        retryTimer = setTimeout(connect, 2500);
        return;
      }

      ws.onopen = () => {
        if (cancelled) return;
        retryCount = 0;
        setConnection('live');
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(event.data as string);
          switch (msg.type) {
            case 'snapshot': {
              const sb = msg.scoreboard as MatchScoreboard;
              setScoreboard(sb);
              setOnlineCount(msg.onlineCount ?? 1);
              if (Array.isArray(msg.recentChat)) {
                setChatMessages(msg.recentChat);
              }
              if (Array.isArray(msg.summaries)) {
                setSummaries(msg.summaries);
              }
              if (typeof msg.lastSeq === 'number' && msg.lastSeq > lastSeqRef.current) {
                lastSeqRef.current = msg.lastSeq;
              }
              break;
            }
            case 'ball': {
              const b = msg.ball as BallRecord;
              const sb = msg.scoreboard as MatchScoreboard;
              const wasNew = b.seq > lastSeqRef.current;
              mergeBall(b);
              setScoreboard(sb);
              if (wasNew && retryCount === 0) {
                if (b.isWicket) {
                  setLastBallFlash('WICKET');
                  callbacksRef.current?.onWicket?.(b, sb);
                } else if (b.runsOffBat === 6) {
                  setLastBallFlash('SIX');
                } else if (b.runsOffBat === 4) {
                  setLastBallFlash('FOUR');
                } else {
                  setLastBallFlash(null);
                }
                if (flashTimer) clearTimeout(flashTimer);
                flashTimer = setTimeout(() => setLastBallFlash(null), 2600);
              }
              break;
            }
            case 'commentary': {
              const seq = msg.seq as number;
              const commentary = msg.commentary as string;
              setBalls((prev) =>
                prev.map((b) =>
                  b.seq === seq ? { ...b, commentary, commentaryStatus: 'ready' } : b
                )
              );
              break;
            }
            case 'chat': {
              const chatMsg = msg.message as ChatMessage;
              setChatMessages((prev) => {
                if (prev.some((c) => c.id === chatMsg.id)) return prev;
                return [...prev, chatMsg].slice(-80);
              });
              break;
            }
            case 'leaderboard_update': {
              setLeaderboard(msg.leaderboard as LeaderboardEntry[]);
              callbacksRef.current?.onScoredOver?.(msg.innings, msg.over, msg.actualRuns);
              break;
            }
            case 'innings_summary': {
              const sum = msg.summary as InningsSummary;
              setSummaries((prev) => {
                const filtered = prev.filter((s) => !(s.loopNumber === sum.loopNumber && s.innings === sum.innings));
                return [...filtered, sum].sort((a, b) => a.innings - b.innings);
              });
              break;
            }
            case 'match_loop': {
              setScoreboard(msg.scoreboard as MatchScoreboard);
              setSummaries([]);
              break;
            }
            case 'presence': {
              setOnlineCount(msg.onlineCount ?? 1);
              break;
            }
            case 'poll_update': {
              setPoll(msg.poll as MatchPollState);
              break;
            }
            case 'reaction_update': {
              setReactions(msg.reactions as Record<ReactionKey, number>);
              setLatestReaction(msg.latest as ReactionKey);
              break;
            }
            default:
              break;
          }
        } catch {
          // Ignore invalid JSON frames
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setConnection(navigator.onLine ? 'reconnecting' : 'offline');
        retryCount += 1;
        const delay = Math.min(5000, 800 * Math.pow(1.4, Math.min(retryCount, 5)));
        retryTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const handleOnline = () => {
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        retryCount = 0;
        connect();
      }
    };
    const handleOffline = () => {
      setConnection('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (retryTimer) clearTimeout(retryTimer);
      if (flashTimer) clearTimeout(flashTimer);
      ws?.close();
    };
  }, [matchId, mergeBall]);

  const appendChatMessage = useCallback((msg: ChatMessage) => {
    setChatMessages((prev) => (prev.some((c) => c.id === msg.id) ? prev : [...prev, msg].slice(-80)));
  }, []);

  return {
    connection,
    scoreboard,
    setScoreboard,
    balls,
    setBalls,
    chatMessages,
    setChatMessages,
    appendChatMessage,
    leaderboard,
    setLeaderboard,
    summaries,
    setSummaries,
    onlineCount,
    lastBallFlash,
    lastSeq: lastSeqRef.current,
    poll,
    setPoll,
    reactions,
    setReactions,
    latestReaction,
  };
}
