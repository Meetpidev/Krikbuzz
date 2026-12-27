import React, { useState } from 'react';
import { api, ApiError } from '../api';

interface AdminSimControlsProps {
  matchId: string;
  token: string;
  isRunning: boolean;
  onRunningChange: (running: boolean) => void;
}

export const AdminSimControls: React.FC<AdminSimControlsProps> = ({
  matchId,
  token,
  isRunning,
  onRunningChange,
}) => {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const runAction = async (
    label: string,
    body: Parameters<typeof api.simulate>[1]
  ) => {
    setBusy(true);
    setNote(null);
    try {
      const res = await api.simulate(matchId, body, token);
      if (typeof res.simulatorRunning === 'boolean') {
        onRunningChange(res.simulatorRunning);
      }
      setNote(`${label} applied.`);
    } catch (err) {
      setNote(err instanceof ApiError ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Admin simulator controls"
      className="rounded-2xl border border-[#DCE0D9] bg-[#FAFBF9] p-4 dark:border-[#2C3C36] dark:bg-[#101815]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#111815] dark:text-[#F1F5F3]">
            Admin Simulator Controls
          </h3>
          <p className="text-xs text-[#55605B] dark:text-[#9CA8A3]">
            Auto-loop {isRunning ? 'running' : 'paused'} · Inject deliveries for live testing
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction(isRunning ? 'Pause' : 'Start', { action: isRunning ? 'pause' : 'start' })}
            className="rounded-lg border border-[#D4D9D2] bg-white px-3 py-1.5 text-xs font-semibold text-[#111815] hover:bg-[#F0F2ED] dark:border-[#2C3C36] dark:bg-[#16201C] dark:text-[#F1F5F3]"
          >
            {isRunning ? 'Pause Loop' : 'Resume Loop'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction('Reset loop', { action: 'reset' })}
            className="rounded-lg border border-[#D4D9D2] bg-white px-3 py-1.5 text-xs font-semibold text-[#111815] hover:bg-[#F0F2ED] dark:border-[#2C3C36] dark:bg-[#16201C] dark:text-[#F1F5F3]"
          >
            New Loop
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <button type="button" disabled={busy} onClick={() => void runAction('Dot', { runsOffBat: 0 })} className="min-h-[38px] rounded-md bg-[#E9ECE6] px-3 py-1.5 font-mono text-xs font-semibold text-[#111815] hover:bg-[#DDE2D9] dark:bg-[#1D2824] dark:text-[#F1F5F3]">0</button>
        <button type="button" disabled={busy} onClick={() => void runAction('Single', { runsOffBat: 1 })} className="min-h-[38px] rounded-md bg-[#E9ECE6] px-3 py-1.5 font-mono text-xs font-semibold text-[#111815] hover:bg-[#DDE2D9] dark:bg-[#1D2824] dark:text-[#F1F5F3]">1</button>
        <button type="button" disabled={busy} onClick={() => void runAction('Two', { runsOffBat: 2 })} className="min-h-[38px] rounded-md bg-[#E9ECE6] px-3 py-1.5 font-mono text-xs font-semibold text-[#111815] hover:bg-[#DDE2D9] dark:bg-[#1D2824] dark:text-[#F1F5F3]">2</button>
        <button type="button" disabled={busy} onClick={() => void runAction('Four', { runsOffBat: 4 })} className="min-h-[38px] rounded-md bg-[#0D6B4B] px-3 py-1.5 font-mono text-xs font-semibold text-white dark:bg-[#22A072] dark:text-[#07120E]">4</button>
        <button type="button" disabled={busy} onClick={() => void runAction('Six', { runsOffBat: 6 })} className="min-h-[38px] rounded-md bg-[#B45309] px-3 py-1.5 font-mono text-xs font-semibold text-white">6</button>
        <button type="button" disabled={busy} onClick={() => void runAction('Wicket', { isWicket: true, wicketType: 'caught' })} className="min-h-[38px] rounded-md bg-[#B91C1C] px-3 py-1.5 font-mono text-xs font-semibold text-white">W</button>
        <button type="button" disabled={busy} onClick={() => void runAction('Wide', { extraType: 'WD', extraRuns: 1 })} className="min-h-[38px] rounded-md border border-[#D4D9D2] bg-white px-3 py-1.5 font-mono text-xs font-semibold text-[#111815] dark:border-[#2C3C36] dark:bg-[#16201C] dark:text-[#F1F5F3]">WD</button>
        <button type="button" disabled={busy} onClick={() => void runAction('No Ball', { extraType: 'NB', extraRuns: 1 })} className="min-h-[38px] rounded-md border border-[#D4D9D2] bg-white px-3 py-1.5 font-mono text-xs font-semibold text-[#111815] dark:border-[#2C3C36] dark:bg-[#16201C] dark:text-[#F1F5F3]">NB</button>
        <button type="button" disabled={busy} onClick={() => void runAction('Random ball', { action: 'step' })} className="min-h-[38px] rounded-md border border-[#0D6B4B] px-3 py-1.5 text-xs font-semibold text-[#0D6B4B] dark:border-[#22A072] dark:text-[#34D399]">Step Random</button>
      </div>

      {note && <p className="mt-2 text-xs text-[#55605B] dark:text-[#9CA8A3]">{note}</p>}
    </section>
  );
};
