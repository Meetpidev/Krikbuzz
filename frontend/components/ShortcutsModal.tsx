import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: '1', desc: 'Switch to Live match feed' },
  { keys: '2', desc: 'Switch to Scorecard & analytics' },
  { keys: '3', desc: 'Switch to Over Predictions' },
  { keys: '4', desc: 'Switch to Fan Chat' },
  { keys: 'M', desc: 'Toggle short audio recaps every three balls' },
  { keys: 'C', desc: 'Copy live score summary to clipboard' },
  { keys: 'D', desc: 'Toggle light / dark theme' },
  { keys: '?', desc: 'Open or close this shortcuts dialog' },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="my-auto w-full max-w-md overflow-hidden rounded-2xl border border-[#DCE0D9] bg-white shadow-2xl dark:border-[#24342E] dark:bg-[#101815]">
        <div className="flex items-center justify-between border-b border-[#E2E5DF] px-5 py-4 dark:border-[#22302B]">
          <h2
            id="shortcuts-title"
            className="text-base font-semibold text-[#111815] dark:text-[#F1F5F3]"
          >
            Keyboard shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#55605B] hover:bg-[#F0F2ED] dark:text-[#9CA8A3] dark:hover:bg-[#1A2622]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <ul className="divide-y divide-[#ECEFE9] px-5 py-2 text-sm dark:divide-[#1E2A25]">
          {SHORTCUTS.map((s) => (
            <li key={s.keys} className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-[#37413D] dark:text-[#C5D0CB]">{s.desc}</span>
              <kbd className="rounded-md border border-[#D4D9D2] bg-[#F5F6F3] px-2 py-0.5 font-mono text-xs font-semibold text-[#111815] dark:border-[#2C3C36] dark:bg-[#16201C] dark:text-[#F1F5F3]">
                {s.keys}
              </kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
