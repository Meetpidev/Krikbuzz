import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, ShieldCheck, Trophy, X, Zap } from 'lucide-react';
import { api, ApiError } from '../api';
import { User } from '../types';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: User) => void;
}

type AuthMode = 'login' | 'signup';

/**
 * Responsive split-panel authentication modal.
 * Fits cleanly across mobile phones, short laptop screens, and wide desktops
 * without vertical clipping, using a single unified Sign In form for fans and admins.
 */
export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onAuthenticated }) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open, onClose]);

  if (!open) return null;

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res =
        mode === 'login'
          ? await api.login({ email: email.trim(), password })
          : await api.signup({ email: email.trim(), password, name: name.trim() });

      onAuthenticated(res.token, res.user);
      setEmail('');
      setPassword('');
      setName('');
      setShowPassword(false);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="slim-scroll my-auto grid w-full max-w-[820px] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] overflow-y-auto rounded-2xl sm:rounded-3xl border border-[#DCE0D9] bg-white shadow-2xl md:grid-cols-12 dark:border-[#24342E] dark:bg-[#101815]">
        {/* Mobile compact stadium banner */}
        <div className="relative flex items-end overflow-hidden bg-[#0B110F] px-5 pt-7 pb-4 text-white md:hidden">
          <img
            src="/src/assets/images/stadium_hero_night_1797848243746.jpg"
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-55"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#070D0A] via-[#070D0A]/75 to-[#070D0A]/45"
          />
          <div className="relative z-10 pr-8">
            <span className="font-display text-xl font-bold tracking-tight text-white">
              Krikbuzz Live
            </span>
            <p className="text-xs text-white/80">
              Live scores, over predictions & crowd chat
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="absolute top-3 right-3 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm hover:bg-black/60"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Desktop editorial stadium showcase */}
        <div className="relative hidden flex-col justify-between overflow-hidden bg-[#0B110F] p-6 text-white md:col-span-5 md:flex lg:p-7">
          <img
            src="/src/assets/images/stadium_hero_night_1797848243746.jpg"
            alt="Floodlit cricket stadium at night"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-55"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#070D0A] via-[#070D0A]/80 to-[#070D0A]/50"
          />

          <div className="relative z-10">
            <span className="font-display text-xl font-bold tracking-tight text-white lg:text-2xl">
              Krikbuzz Live
            </span>
            <p className="mt-3 font-display text-2xl font-bold leading-tight text-balance lg:text-3xl">
              Every ball, every call, under the lights.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-white/80 lg:text-sm">
              One account for live over predictions, moderated crowd chat, and instant wicket alerts.
            </p>
          </div>

          <ul className="relative z-10 mt-6 space-y-2.5 border-t border-white/15 pt-4 text-xs text-white/85">
            <li className="flex items-center gap-2.5">
              <Zap className="h-4 w-4 shrink-0 text-[#6EE7B7]" aria-hidden="true" />
              <span>Sub-second live score & commentary</span>
            </li>
            <li className="flex items-center gap-2.5">
              <Trophy className="h-4 w-4 shrink-0 text-[#FCD34D]" aria-hidden="true" />
              <span>Over predictions & live leaderboard</span>
            </li>
            <li className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#6EE7B7]" aria-hidden="true" />
              <span>Moderated real-time fan chat</span>
            </li>
          </ul>
        </div>

        {/* Right clean unified auth form */}
        <div className="relative flex flex-col justify-center p-5 sm:p-6 md:col-span-7 lg:p-7">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="absolute top-3.5 right-3.5 hidden h-9 w-9 items-center justify-center rounded-full text-[#55605B] transition-colors hover:bg-[#F0F2ED] hover:text-[#111815] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] md:inline-flex dark:text-[#9CA8A3] dark:hover:bg-[#1A2622] dark:hover:text-[#F1F5F3]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="md:pr-8">
            <p className="text-xs font-semibold text-[#0D6B4B] dark:text-[#34D399]">
              {mode === 'login' ? 'Welcome back' : 'Join the match centre'}
            </p>
            <h2
              id="auth-modal-title"
              className="mt-0.5 font-display text-2xl font-bold tracking-tight text-[#111815] sm:text-3xl dark:text-[#F1F5F3]"
            >
              {mode === 'login' ? 'Sign in to your account' : 'Create your account'}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#55605B] dark:text-[#9CA8A3]">
              {mode === 'login'
                ? 'Use your email and password to sign in as a fan or admin.'
                : 'Sign up in seconds to predict overs, vote in polls, and chat live.'}
            </p>
          </div>

          {/* Segmented switcher: Sign In vs Sign Up */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-[#F0F2ED] p-1 dark:bg-[#0B110F]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`min-h-[36px] rounded-lg text-xs font-semibold transition-all ${
                mode === 'login'
                  ? 'bg-white text-[#111815] shadow-sm dark:bg-[#182420] dark:text-[#F1F5F3]'
                  : 'text-[#55605B] hover:text-[#111815] dark:text-[#9CA8A3] dark:hover:text-[#F1F5F3]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`min-h-[36px] rounded-lg text-xs font-semibold transition-all ${
                mode === 'signup'
                  ? 'bg-white text-[#111815] shadow-sm dark:bg-[#182420] dark:text-[#F1F5F3]'
                  : 'text-[#55605B] hover:text-[#111815] dark:text-[#9CA8A3] dark:hover:text-[#F1F5F3]'
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-semibold text-[#2E3834] dark:text-[#C5D0CB]"
                >
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#D4D9D2] bg-[#FAFBF9] px-3.5 text-sm text-[#111815] placeholder-[#7A857F] transition-colors focus:border-[#0D6B4B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0D6B4B]/20 dark:border-[#2C3C36] dark:bg-[#0B110F] dark:text-[#F1F5F3] dark:placeholder-[#6B7A74] dark:focus:border-[#22A072] dark:focus:bg-[#0E1613]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-semibold text-[#2E3834] dark:text-[#C5D0CB]"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-[#D4D9D2] bg-[#FAFBF9] px-3.5 text-sm text-[#111815] placeholder-[#7A857F] transition-colors focus:border-[#0D6B4B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0D6B4B]/20 dark:border-[#2C3C36] dark:bg-[#0B110F] dark:text-[#F1F5F3] dark:placeholder-[#6B7A74] dark:focus:border-[#22A072] dark:focus:bg-[#0E1613]"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-semibold text-[#2E3834] dark:text-[#C5D0CB]"
              >
                Password
              </label>
              <div className="relative mt-1">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="min-h-[42px] w-full rounded-xl border border-[#D4D9D2] bg-[#FAFBF9] pr-11 pl-3.5 text-sm text-[#111815] placeholder-[#7A857F] transition-colors focus:border-[#0D6B4B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0D6B4B]/20 dark:border-[#2C3C36] dark:bg-[#0B110F] dark:text-[#F1F5F3] dark:placeholder-[#6B7A74] dark:focus:border-[#22A072] dark:focus:bg-[#0E1613]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-1.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#6A7570] transition-colors hover:bg-[#EAECE7] hover:text-[#111815] dark:text-[#86948E] dark:hover:bg-[#1A2622] dark:hover:text-[#F1F5F3]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-[#B91C1C]/25 bg-[#FEF2F2] px-3.5 py-2 text-xs font-medium text-[#991B1B] dark:border-[#F05252]/30 dark:bg-[#2A1212] dark:text-[#FCA5A5]"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-1 min-h-[44px] w-full rounded-xl bg-[#0D6B4B] px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-[#0A543B] active:scale-[0.99] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6B4B] focus-visible:ring-offset-2 dark:bg-[#22A072] dark:text-[#07120E] dark:hover:bg-[#34D399]"
            >
              {loading
                ? 'Please wait…'
                : mode === 'login'
                ? 'Sign In'
                : 'Create Account'}
            </button>
          </form>

          <p className="mt-4 text-center text-xs text-[#6A7570] dark:text-[#86948E]">
            {mode === 'login' ? (
              <>
                New to Krikbuzz Live?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className="font-semibold text-[#0D6B4B] hover:underline dark:text-[#34D399]"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-semibold text-[#0D6B4B] hover:underline dark:text-[#34D399]"
                >
                  Sign in instead
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
};
