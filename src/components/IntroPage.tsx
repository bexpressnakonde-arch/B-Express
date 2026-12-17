import { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { BRAND_MARK_IMAGE, VEHICLE_CATEGORY_IMAGES } from '../data/nakondePlaces';
import { RealIcon } from './RealIcon';
import type { AppConfig, AppPage, RideCategory } from '../types';

interface IntroPageProps {
  config: AppConfig;
  autoAdvance?: boolean;
  onEnterApp: (targetPage?: AppPage, category?: RideCategory) => void;
}

const INTRO_DURATION_MS = 5000;

export function IntroPage({ config, autoAdvance = true, onEnterApp }: IntroPageProps) {
  const [exiting, setExiting] = useState(false);
  const [paused, setPaused] = useState(!autoAdvance);
  const [remainingMs, setRemainingMs] = useState(INTRO_DURATION_MS);

  const handleEnter = useCallback(
    (targetPage: AppPage = 'home', category?: RideCategory) => {
      if (exiting) return;
      setExiting(true);
      window.setTimeout(() => {
        onEnterApp(targetPage, category);
      }, 260);
    },
    [exiting, onEnterApp]
  );

  // Smooth auto-countdown to open Home page automatically after intro finishes
  useEffect(() => {
    if (paused || exiting) return;
    const interval = window.setInterval(() => {
      setRemainingMs((prev) => {
        const next = Math.max(0, prev - 50);
        if (next === 0) {
          window.clearInterval(interval);
        }
        return next;
      });
    }, 50);
    return () => window.clearInterval(interval);
  }, [paused, exiting]);

  useEffect(() => {
    if (!paused && !exiting && remainingMs === 0) {
      handleEnter('home');
    }
  }, [paused, exiting, remainingMs, handleEnter]);

  const progressRatio = Math.min(1, Math.max(0, 1 - remainingMs / INTRO_DURATION_MS));
  const secondsLeft = Math.ceil(remainingMs / 1000);

  return (
    <div
      className={`h-full w-full overflow-y-auto bg-gradient-to-br from-blue-950 via-blue-900 to-slate-950 text-white flex flex-col justify-between transition-all duration-300 ease-out ${
        exiting ? 'opacity-0 scale-[1.015]' : 'opacity-100 scale-100'
      }`}
    >
      {/* Top Minimal Intro Bar */}
      <div className="max-w-6xl mx-auto w-full px-5 sm:px-8 pt-5 pb-2 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 text-xs font-semibold text-blue-200">
          <img
            src={BRAND_MARK_IMAGE}
            alt="B-Express"
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-lg bg-white p-0.5 object-contain shrink-0"
          />
          <span>B-Express Nakonde</span>
          <span aria-hidden="true" className="text-blue-400">·</span>
          <span className="hidden sm:inline text-sky-200">Nakonde Town &amp; Border Mobility</span>
        </div>

        <div className="flex items-center gap-2">
          {autoAdvance && !paused && (
            <button
              type="button"
              onClick={() => setPaused(true)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-blue-100 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Stay on Intro
            </button>
          )}
          <button
            type="button"
            onClick={() => handleEnter('home')}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <span>Skip Intro</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Center Full-Screen Intro Stage */}
      <div className="max-w-6xl mx-auto w-full px-5 sm:px-8 py-6 sm:py-10 flex-1 flex flex-col justify-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left Column: Animated Brand Reveal & Enter CTA */}
          <div className="lg:col-span-7 space-y-6">
            <div className="flex items-center gap-4 sm:gap-5 intro-scale-in">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-white p-2.5 shadow-2xl ring-4 ring-sky-400/25 flex items-center justify-center shrink-0">
                <img
                  src={BRAND_MARK_IMAGE}
                  alt="B-Express Nakonde Logo"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
              <div>
                <div className="text-xs font-bold tracking-wider text-sky-300">
                  Welcome to Nakonde · Muchinga Province, Zambia
                </div>
                <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight font-display mt-1 text-balance leading-[1.08]">
                  {config.introTitle}
                </h1>
              </div>
            </div>

            <p className="text-base sm:text-lg text-blue-100 leading-relaxed max-w-2xl intro-fade-up intro-delay-1">
              {config.introSubtitle}
            </p>

            {/* Primary & Quick Action Buttons */}
            <div className="space-y-3 pt-1 intro-fade-up intro-delay-2">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleEnter('home')}
                  className="min-h-[52px] px-7 py-3 bg-white hover:bg-blue-50 active:scale-[0.99] text-blue-950 font-extrabold text-sm sm:text-base rounded-2xl shadow-xl flex items-center gap-2.5 transition-all whitespace-nowrap shrink-0"
                >
                  <RealIcon name="home" alt="Home" className="w-5 h-5" />
                  <span>{config.introButtonText || 'Open Home Page'}</span>
                  <ArrowRight className="w-4 h-4 text-blue-700" />
                </button>

                <button
                  type="button"
                  onClick={() => handleEnter('customer')}
                  className="min-h-[52px] px-5 py-3 bg-blue-700 hover:bg-blue-600 border border-blue-400/50 text-white font-bold text-sm rounded-2xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <RealIcon name="moto" alt="Book Ride" className="w-6 h-5" />
                  <span>{config.requestRideButtonText}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleEnter('driver')}
                  className="min-h-[52px] px-5 py-3 bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-sm rounded-2xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <RealIcon name="car" alt="Driver Portal" className="w-6 h-5" />
                  <span>Driver Portal</span>
                </button>
              </div>

              {/* Smooth Intro Auto-Open Progress Bar */}
              {!paused && (
                <div className="max-w-md space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-xs text-sky-200/90 font-medium">
                    <span>Opening Home page automatically in {secondsLeft}s</span>
                    <span className="font-mono tabular-nums text-white/80">
                      {Math.round(progressRatio * 100)}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-400 via-teal-300 to-white origin-left transition-transform duration-75 ease-linear"
                      style={{ transform: `scaleX(${progressRatio})` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Ride Segments Preview (Motorbikes ON TOP, Cars DOWN) + Highlights */}
          <div
            onClick={() => setPaused(true)}
            className="lg:col-span-5 bg-white text-slate-900 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 intro-fade-up intro-delay-3"
          >
            {/* Three Ride Segments: Motorbikes, Taxi Cars & Ride Trucks */}
            <div className="space-y-2.5">
              {config.motorcyclesEnabled && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleEnter('customer', 'moto_budget');
                  }}
                  className="w-full rounded-2xl border border-sky-200 bg-sky-50/70 hover:bg-sky-50 p-3 flex items-center gap-3 text-left transition-colors"
                >
                  <img
                    src={VEHICLE_CATEGORY_IMAGES.moto_budget}
                    alt="Nakonde Motorbikes"
                    referrerPolicy="no-referrer"
                    className="w-16 h-12 rounded-xl object-contain bg-white border border-sky-100 p-1 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-sky-950 flex items-center gap-1.5">
                      <RealIcon name="moto" alt="Motorbikes" className="w-5 h-4" />
                      <span>Motorbikes · Fast Nakonde Rides</span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5 truncate">
                      Budget &amp; Express Motorbikes across town &amp; border
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-sky-600 shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleEnter('customer', 'car_economy');
                }}
                className="w-full rounded-2xl border border-blue-200 bg-blue-50/70 hover:bg-blue-50 p-3 flex items-center gap-3 text-left transition-colors"
              >
                <img
                  src={VEHICLE_CATEGORY_IMAGES.car_comfort}
                  alt="Nakonde Taxi Cars"
                  referrerPolicy="no-referrer"
                  className="w-16 h-12 rounded-xl object-contain bg-white border border-blue-100 p-1 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-extrabold text-blue-950 flex items-center gap-1.5">
                    <RealIcon name="car" alt="Taxi Cars" className="w-5 h-4" />
                    <span>Taxi Cars · Economy to Executive</span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 truncate">
                    Licensed comfort sedans &amp; VIP SUVs in Nakonde
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-blue-700 shrink-0" />
              </button>

              {(config.trucksEnabled ?? true) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleEnter('customer', 'truck_pickup');
                  }}
                  className="w-full rounded-2xl border border-amber-200 bg-amber-50/70 hover:bg-amber-50 p-3 flex items-center gap-3 text-left transition-colors"
                >
                  <img
                    src={VEHICLE_CATEGORY_IMAGES.truck_canter}
                    alt="Nakonde Ride Trucks"
                    referrerPolicy="no-referrer"
                    className="w-16 h-12 rounded-xl object-contain bg-white border border-amber-100 p-1 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
                      <RealIcon name="truck" alt="Ride Trucks" className="w-5 h-4" />
                      <span>Ride Trucks · Cargo &amp; Goods Hire</span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5 truncate">
                      Pickup 1T, Canter 3T &amp; Heavy Box 10T nearest trucks
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-amber-700 shrink-0" />
                </button>
              )}
            </div>

            <div className="border-t border-slate-100 pt-3.5 space-y-3 text-sm">
              <div className="flex items-start gap-3">
                <RealIcon name="mapPin" alt="Classic Nakonde Street Map" className="w-8 h-8 shrink-0" />
                <div>
                  <div className="font-bold text-blue-950 text-xs">
                    Classic Nakonde &amp; Border Street Map · 3D View, Current Location &amp; Voice
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Navigate freely across Nakonde, Katozi, Ntindi, Wulondo Checkpoint, and Tunduma Border with 3D buildings, optional Current Location, and spoken turn-by-turn directions.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <RealIcon name="shield" alt="Verified" className="w-8 h-8 shrink-0" />
                <div>
                  <div className="font-bold text-blue-950 text-xs">Admin-Verified Drivers &amp; Safe Trips</div>
                  <p className="text-[11px] text-slate-600">
                    Every driver is verified with an active subscription and live trip tracking.
                  </p>
                </div>
              </div>

              {config.promoCodesEnabled && (
                <div className="flex items-start gap-3">
                  <RealIcon name="promoGift" alt="Promo Discount" className="w-8 h-8 shrink-0" />
                  <div>
                    <div className="font-bold text-blue-950 text-xs">10% Off First-Time Promo Rides</div>
                    <p className="text-[11px] text-slate-600">
                      Use a Nakonde promo code on your first trip for an instant 10% fare discount.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <footer className="border-t border-white/10 py-3.5 px-6 text-center text-xs text-blue-200/80">
        B-Express Nakonde Only · Nakonde Market · ZRA Border · Tunduma · TAZARA
      </footer>
    </div>
  );
}
