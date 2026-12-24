import { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import introHighwayImg from '../assets/images/intro_international_highway_1797716947455.jpg';
import { BRAND_MARK_IMAGE } from '../data/nakondePlaces';
import type { AppConfig, AppPage, RideCategory } from '../types';

interface IntroPageProps {
  config: AppConfig;
  autoAdvance?: boolean;
  onEnterApp: (targetPage?: AppPage, category?: RideCategory) => void;
}

const COUNT_DURATION_MS = 2800;

export function IntroPage({ config, autoAdvance = true, onEnterApp }: IntroPageProps) {
  const [exiting, setExiting] = useState(false);
  const [count, setCount] = useState(0);
  const [completed, setCompleted] = useState(false);

  const handleEnter = useCallback(
    (targetPage: AppPage = 'home', category?: RideCategory) => {
      if (exiting) return;
      setExiting(true);
      window.setTimeout(() => {
        onEnterApp(targetPage, category);
      }, 320);
    },
    [exiting, onEnterApp]
  );

  // Smooth classic 0 -> 100 count-up animation driven by requestAnimationFrame
  useEffect(() => {
    let rafId = 0;
    const startedAt = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startedAt;
      const linear = Math.min(1, elapsed / COUNT_DURATION_MS);
      // Classic cubic ease-out-in feel so 0 -> 100 counts visibly, briskly, and finishes cleanly at 100
      const eased =
        linear < 0.85
          ? (linear / 0.85) * 0.92
          : 0.92 + ((linear - 0.85) / 0.15) * 0.08;
      const nextValue = Math.min(100, Math.round(eased * 100));
      setCount(nextValue);

      if (linear < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setCount(100);
        setCompleted(true);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // Automatically open Home smoothly right after the counter hits 100
  useEffect(() => {
    if (!completed || !autoAdvance || exiting) return;
    const t = window.setTimeout(() => {
      handleEnter('home');
    }, 420);
    return () => window.clearTimeout(t);
  }, [completed, autoAdvance, exiting, handleEnter]);

  const outerRadius = 74;
  const outerCircumference = 2 * Math.PI * outerRadius;
  const strokeDashoffset = outerCircumference * (1 - count / 100);

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-slate-950 text-white flex flex-col items-center justify-between px-6 py-7 sm:py-9 select-none transition-all duration-300 ease-out ${
        exiting ? 'opacity-0 scale-[1.02]' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle Classic International Highway Backdrop & Deep Royal Vignette */}
      <img
        src={introHighwayImg}
        alt="B-Express International Corridor"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover opacity-25 scale-105"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-slate-950/92 via-blue-950/80 to-slate-950/96" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(56,189,248,0.14)_0%,rgba(15,23,42,0)_62%)]" />

      {/* Minimal Top Action Row (Skip only — zero text clutter) */}
      <div className="relative z-10 w-full max-w-4xl flex items-center justify-end">
        <button
          type="button"
          onClick={() => handleEnter('home')}
          className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold tracking-wide text-slate-200 transition-colors"
        >
          Skip
        </button>
      </div>

      {/* Center Stage: Official B-Express App Logo + Classic Animated Crest + 0 to 100 Counter */}
      <div className="relative z-10 flex flex-col items-center justify-center text-center space-y-7 intro-scale-in">
        {/* Classic Animated Concentric Crest around the exact Top-Bar B-Express Logo */}
        <div className="relative w-52 h-52 sm:w-60 sm:h-60 flex items-center justify-center">
          {/* Soft Classic Gold-Blue Glow */}
          <div className="absolute inset-4 rounded-full bg-gradient-to-tr from-blue-600/25 via-sky-400/15 to-amber-400/25 blur-2xl" />

          {/* Outer Slow-Rotating Filigree Compass Ring */}
          <svg
            className="absolute inset-0 w-full h-full intro-orbit-slow opacity-70"
            viewBox="0 0 200 200"
            aria-hidden="true"
          >
            <circle
              cx="100"
              cy="100"
              r="94"
              fill="none"
              stroke="rgba(251,191,36,0.32)"
              strokeWidth="1"
              strokeDasharray="4 8"
            />
            <circle cx="100" cy="6" r="2.5" fill="#FDE68A" />
            <circle cx="194" cy="100" r="2" fill="#38BDF8" />
            <circle cx="100" cy="194" r="2.5" fill="#FDE68A" />
            <circle cx="6" cy="100" r="2" fill="#38BDF8" />
          </svg>

          {/* Counter-Rotating Architectural Inner Ring */}
          <svg
            className="absolute inset-2.5 w-[calc(100%-20px)] h-[calc(100%-20px)] intro-orbit-reverse opacity-60"
            viewBox="0 0 180 180"
            aria-hidden="true"
          >
            <circle
              cx="90"
              cy="90"
              r="82"
              fill="none"
              stroke="rgba(148,163,184,0.28)"
              strokeWidth="1"
              strokeDasharray="18 10 4 10"
            />
          </svg>

          {/* Synchronized 0 -> 100 Progress Arc Ring */}
          <svg
            className="absolute inset-0 w-full h-full -rotate-90"
            viewBox="0 0 176 176"
            aria-hidden="true"
          >
            <circle
              cx="88"
              cy="88"
              r={outerRadius}
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="3.5"
            />
            <circle
              cx="88"
              cy="88"
              r={outerRadius}
              fill="none"
              stroke="url(#bExpressClassicArc)"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray={outerCircumference}
              strokeDashoffset={strokeDashoffset}
            />
            <defs>
              <linearGradient id="bExpressClassicArc" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#F59E0B" />
                <stop offset="50%" stopColor="#FDE68A" />
                <stop offset="100%" stopColor="#38BDF8" />
              </linearGradient>
            </defs>
          </svg>

          {/* Official B-Express Company Logo (exact same logo used at top of the app) */}
          <div className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-full bg-white p-4 sm:p-5 shadow-[0_0_50px_rgba(37,99,235,0.45)] ring-2 ring-amber-300/80 flex items-center justify-center intro-logo-float">
            <img
              src={BRAND_MARK_IMAGE}
              alt="B-Express Logo"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          </div>
        </div>

        {/* Clean Single-Line Brand Title */}
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-[0.14em] uppercase font-display text-white">
            B-EXPRESS
          </h1>
          <div className="h-[1.5px] w-16 mx-auto bg-gradient-to-r from-transparent via-amber-300 to-transparent" />
        </div>

        {/* Prominent Classic 0 to 100 Live Counter + Sleek Progress Bar */}
        <div className="w-60 sm:w-72 space-y-3">
          <div className="flex items-baseline justify-center gap-1">
            <span className="text-4xl sm:text-5xl font-extrabold font-mono tabular-nums tracking-tight bg-gradient-to-b from-white via-amber-100 to-amber-300 bg-clip-text text-transparent">
              {count}
            </span>
            <span className="text-lg sm:text-xl font-bold font-mono text-amber-300/90">%</span>
          </div>

          <div className="h-1.5 w-full rounded-full bg-white/12 overflow-hidden p-[1px]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-blue-500 via-sky-300 to-amber-300 origin-left"
              style={{ width: `${count}%` }}
            />
          </div>

          {completed && !autoAdvance && (
            <button
              type="button"
              onClick={() => handleEnter('home')}
              className="mt-2 w-full min-h-[44px] px-6 py-2.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm rounded-xl shadow-lg inline-flex items-center justify-center gap-2 transition-colors"
            >
              <span>{config.introButtonText || 'Enter B-Express'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Subtle Bottom Hairline Accent (No word stacks) */}
      <div className="relative z-10 w-24 h-1 rounded-full bg-white/15" />
    </div>
  );
}
