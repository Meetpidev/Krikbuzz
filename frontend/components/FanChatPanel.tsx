import React, { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { api, ApiError } from '../api';
import { ChatMessage, User } from '../types';

interface FanChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  onMessageSent: (msg: ChatMessage) => void;
  user: User | null;
  token: string | null;
  onRequireAuth: () => void;
  compact?: boolean;
}

export const FanChatPanel: React.FC<FanChatPanelProps> = ({
  matchId,
  messages,
  onMessageSent,
  user,
  token,
  onRequireAuth,
  compact = false,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const listEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setErrorMsg(null);
    try {
      const res = await api.sendChat(matchId, trimmed, token);
      onMessageSent(res.message);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setErrorMsg(`Blocked by moderation: ${err.reason || err.message}`);
        } else if (err.status === 429) {
          setErrorMsg(err.message);
        } else {
          setErrorMsg(err.message);
        }
      } else {
        setErrorMsg('Could not send message. Please try again.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Live fan chat"
      className="flex flex-col overflow-hidden rounded-2xl border border-[#E2E5DF] bg-white dark:border-[#22302B] dark:bg-[#121A17]"
    >
      <div className="flex items-center justify-between border-b border-[#E2E5DF] px-4 py-3 dark:border-[#22302B]">
        <div>
          <h2 className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
            Fan chat
          </h2>
          <p className="text-[11px] text-[#55605B] dark:text-[#9CA8A3]">
            Moderated live · 5 msgs / 10s limit
          </p>
        </div>
        <span className="font-mono text-[11px] text-[#6A7570] tabular-nums dark:text-[#86948E]">
          {messages.length}
        </span>
      </div>

      <div
        className={`slim-scroll flex-1 space-y-3 overflow-y-auto px-4 py-3 ${
          compact ? 'max-h-[300px] min-h-[220px]' : 'max-h-[460px] min-h-[320px]'
        }`}
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[160px] flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-[#111815] dark:text-[#F1F5F3]">
              Start the crowd banter
            </p>
            <p className="mt-1 text-xs text-[#55605B] dark:text-[#9CA8A3]">
              Messages are checked automatically to keep chat respectful.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = user?.id === msg.userId;
            return (
              <div key={msg.id} className="space-y-0.5 text-sm">
                <div className="flex items-baseline gap-1.5 text-xs">
                  <span
                    className={`font-semibold ${
                      msg.userRole === 'admin'
                        ? 'text-[#B91C1C] dark:text-[#F87171]'
                        : isMine
                        ? 'text-[#0D6B4B] dark:text-[#34D399]'
                        : 'text-[#111815] dark:text-[#F1F5F3]'
                    }`}
                  >
                    {msg.userName}
                  </span>
                  {msg.userRole === 'admin' && (
                    <span className="text-[11px] font-medium text-[#B91C1C] dark:text-[#F87171]">
                      · Admin
                    </span>
                  )}
                  <span className="font-mono text-[10px] text-[#7A857F] tabular-nums dark:text-[#7D8C86]">
                    {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="break-words text-sm leading-snug text-[#2E3834] dark:text-[#D5DFDA]">
                  {msg.text}
                </p>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="border-t border-[#E2E5DF] bg-[#FAFBF9] p-3 dark:border-[#22302B] dark:bg-[#0E1512]"
      >
        {errorMsg && (
          <p role="alert" className="mb-2 text-xs font-medium text-[#B91C1C] dark:text-[#F87171]">
            {errorMsg}
          </p>
        )}
        {user ? (
          <div className="flex items-center gap-2">
            <label htmlFor={`chat-input-${compact ? 'side' : 'main'}`} className="sr-only">
              Write a message to fan chat
            </label>
            <input
              id={`chat-input-${compact ? 'side' : 'main'}`}
              type="text"
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="React to the latest ball…"
              disabled={sending}
              className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm text-[#111815] placeholder-[#7A857F] focus:border-[#0D6B4B] focus:outline-none focus:ring-2 focus:ring-[#0D6B4B]/20 dark:border-[#2C3C36] dark:bg-[#121A17] dark:text-[#F1F5F3] dark:placeholder-[#71807A] dark:focus:border-[#22A072]"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              aria-label="Send message"
              className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg bg-[#0D6B4B] text-white transition-colors hover:bg-[#0A543B] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] dark:bg-[#22A072] dark:text-[#07120E]"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onRequireAuth}
            className="min-h-[42px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3 text-xs font-semibold text-[#111815] transition-colors hover:bg-[#F0F2ED] dark:border-[#2C3C36] dark:bg-[#121A17] dark:text-[#F1F5F3] dark:hover:bg-[#1A2622]"
          >
            Sign in to join fan chat
          </button>
        )}
      </form>
    </section>
  );
};
