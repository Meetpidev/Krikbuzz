import React from 'react';
import { AppTab, User } from '../types';

interface HeaderProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  user: User | null;
  onOpenAuth: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: 'live', label: 'Live' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Fan Chat' },
];

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onTabChange,
  user,
  onOpenAuth,
  onLogout,
}) => {
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-[#E2E5DF] bg-white/95 backdrop-blur-md dark:border-[#22302B] dark:bg-[#0B110F]/95">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-3 px-3.5 sm:gap-8 sm:px-6">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => onTabChange('live')}
          className="font-display text-xl font-bold tracking-tight text-[#111815] transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] sm:text-2xl dark:text-[#F1F5F3] dark:focus-visible:ring-[#22A072] whitespace-nowrap shrink-0"
        >
          Krikbuzz Live
        </button>

        {/* Zone 2: Clean single-line text nav links */}
        <nav aria-label="Primary" className="hidden md:flex items-center gap-6 lg:gap-7">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] dark:focus-visible:ring-[#22A072] ${
                  isActive
                    ? 'text-[#0D6B4B] dark:text-[#34D399]'
                    : 'text-[#55605B] hover:text-[#111815] dark:text-[#9CA8A3] dark:hover:text-[#F1F5F3]'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                {item.label}
                {isActive && (
                  <span className="absolute right-0 -bottom-[17px] left-0 h-0.5 bg-[#0D6B4B] dark:bg-[#22A072]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary auth action */}
        <div className="flex items-center gap-2 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onLogout}
              title={`${user.name} (${user.role}) — Sign out`}
              className="max-w-[155px] truncate rounded-lg border border-[#D4D9D2] bg-[#F5F6F3] px-3 py-2 text-xs font-semibold text-[#111815] transition-colors hover:bg-[#EAECE7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] sm:max-w-[210px] sm:px-3.5 dark:border-[#2C3C36] dark:bg-[#16201C] dark:text-[#F1F5F3] dark:hover:bg-[#1E2C27] whitespace-nowrap shrink-0"
            >
              {user.name.split(' ')[0]} · Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-[#0D6B4B] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0A543B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] focus-visible:ring-offset-2 dark:bg-[#22A072] dark:text-[#07120E] dark:hover:bg-[#34D399] whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
