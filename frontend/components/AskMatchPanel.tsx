import React, { useRef, useState } from 'react';
import { Mic, MicOff, Send } from 'lucide-react';
import { api, ApiError } from '../api';

interface AskMatchPanelProps {
  matchId: string;
}

interface QAEntry {
  id: string;
  question: string;
  answer: string;
  grounded: boolean;
  isError?: boolean;
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who has the most wickets?',
  'What is the current run rate?',
  'What will the weather be like?',
];

export const AskMatchPanel: React.FC<AskMatchPanelProps> = ({ matchId }) => {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [history, setHistory] = useState<QAEntry[]>([]);
  const recognitionRef = useRef<any>(null);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2 || loading) return;

    setLoading(true);
    setQuestion('');
    const id = String(Date.now());
    try {
      const res = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [
        { id, question: trimmed, answer: res.answer, grounded: res.grounded },
        ...prev,
      ].slice(0, 8));
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to reach Ask the Match right now.';
      setHistory((prev) => [
        { id, question: trimmed, answer: msg, grounded: false, isError: true },
        ...prev,
      ].slice(0, 8));
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setHistory((prev) => [
        {
          id: String(Date.now()),
          question: 'Voice input',
          answer: 'Voice recognition is not supported in this browser. Type your question below.',
          grounded: false,
          isError: true,
        },
        ...prev,
      ].slice(0, 8));
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setQuestion(transcript);
        void submitQuestion(transcript);
      }
    };
    recognitionRef.current = rec;
    rec.start();
  };

  return (
    <section
      aria-label="Ask the match"
      className="rounded-2xl border border-[#E2E5DF] bg-white p-4 dark:border-[#22302B] dark:bg-[#121A17]"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
            Ask the match
          </h2>
          <p className="text-[11px] text-[#55605B] dark:text-[#9CA8A3]">
            Answers strictly from stored match data
          </p>
        </div>
      </div>

      {/* Quick prompt chips */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void submitQuestion(s)}
            disabled={loading}
            className="rounded-md border border-[#DCE0D9] bg-[#F5F6F3] px-2.5 py-1 text-[11px] font-medium text-[#2E3834] transition-colors hover:bg-[#E8ECE4] disabled:opacity-50 dark:border-[#263530] dark:bg-[#16201C] dark:text-[#C5D0CB] dark:hover:bg-[#1F2D27]"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Input form with Voice trigger */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
        className="mt-3 flex items-center gap-2"
      >
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about this match
        </label>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask stats, wickets, extras…"
          disabled={loading}
          className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-[#D4D9D2] bg-[#FAFBF9] px-3 text-sm text-[#111815] placeholder-[#7A857F] focus:border-[#0D6B4B] focus:outline-none focus:ring-2 focus:ring-[#0D6B4B]/20 dark:border-[#2C3C36] dark:bg-[#0B110F] dark:text-[#F1F5F3] dark:placeholder-[#71807A] dark:focus:border-[#22A072]"
        />
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
          title="Ask with voice"
          className={`inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] ${
            listening
              ? 'border-[#B91C1C] bg-[#B91C1C] text-white'
              : 'border-[#D4D9D2] bg-white text-[#37413D] hover:bg-[#F0F2ED] dark:border-[#2C3C36] dark:bg-[#16201C] dark:text-[#D1DBD6]'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
        </button>
        <button
          type="submit"
          disabled={loading || question.trim().length < 2}
          aria-label="Submit question"
          className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg bg-[#0D6B4B] text-white transition-colors hover:bg-[#0A543B] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] dark:bg-[#22A072] dark:text-[#07120E]"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>

      {/* Answers */}
      {loading && (
        <p className="mt-3 text-xs text-[#55605B] dark:text-[#9CA8A3]">
          Checking stored scorecard…
        </p>
      )}
      {history.length > 0 && (
        <div className="slim-scroll mt-3 max-h-[240px] space-y-3 overflow-y-auto border-t border-[#ECEFE9] pt-3 dark:border-[#1E2A25]">
          {history.map((item) => (
            <div key={item.id} className="space-y-1 text-xs">
              <p className="font-semibold text-[#111815] dark:text-[#F1F5F3]">
                {item.question}
              </p>
              <p
                className={`leading-relaxed ${
                  item.isError
                    ? 'text-[#B91C1C] dark:text-[#F87171]'
                    : 'text-[#434F4A] dark:text-[#C5D0CB]'
                }`}
              >
                {item.answer}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
