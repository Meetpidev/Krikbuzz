import React, { useState } from 'react';
import { Bell, BellOff, Download } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D4D9D2] bg-white px-3 py-1.5 text-xs font-medium text-[#111815] transition-colors hover:bg-[#F0F2ED] whitespace-nowrap shrink-0 dark:border-[#2C3C36] dark:bg-[#16201C] dark:text-[#F1F5F3] dark:hover:bg-[#1E2B26]"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D4D9D2] bg-white px-3 py-1.5 text-xs font-medium text-[#111815] transition-colors hover:bg-[#F0F2ED] whitespace-nowrap shrink-0 dark:border-[#2C3C36] dark:bg-[#16201C] dark:text-[#F1F5F3]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Install App
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-sm rounded-2xl border border-[#E2E5DF] bg-white p-5 shadow-xl dark:border-[#22302B] dark:bg-[#121A17]">
              <h3 className="text-base font-semibold text-[#111815] dark:text-[#F1F5F3]">
                Install Krikbuzz Live
              </h3>
              <p className="mt-2 text-sm text-[#55605B] dark:text-[#9CA8A3]">
                1. Tap the <strong>Share</strong> button in Safari.<br />
                2. Select <strong>Add to Home Screen</strong> for offline scorecard access.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 min-h-[40px] w-full rounded-lg bg-[#0D6B4B] text-sm font-semibold text-white dark:bg-[#22A072] dark:text-[#07120E]"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

interface WicketAlertsToggleProps {
  enabled: boolean;
  onToggle: () => void;
}

export const WicketAlertsToggle: React.FC<WicketAlertsToggleProps> = ({ enabled, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-pressed={enabled}
    aria-label={enabled ? 'Disable wicket push alerts' : 'Enable wicket push alerts'}
    title={enabled ? 'Disable wicket push alerts' : 'Enable wicket push alerts'}
    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:px-3 ${
      enabled
        ? 'border-[#0D6B4B] bg-[#EFFAF5] text-[#0D6B4B] dark:border-[#22A072] dark:bg-[#132920] dark:text-[#6EE7B7]'
        : 'border-[#D4D9D2] bg-white text-[#37413D] hover:bg-[#F0F2ED] dark:border-[#2C3C36] dark:bg-[#16201C] dark:text-[#D1DBD6]'
    }`}
  >
    {enabled ? <Bell className="h-3.5 w-3.5" aria-hidden="true" /> : <BellOff className="h-3.5 w-3.5" aria-hidden="true" />}
    <span className="hidden sm:inline">{enabled ? 'Wicket Alerts On' : 'Wicket Alerts'}</span>
  </button>
);

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-4 z-50 rounded-lg border border-[#B45309]/40 bg-[#B45309] px-3 py-2 text-xs font-semibold text-white shadow-lg lg:bottom-4"
    >
      Offline mode — showing cached scorecard.
    </div>
  );
};
