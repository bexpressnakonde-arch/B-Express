import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
} from 'lucide-react';
import { RealIcon } from './RealIcon';
import {
  formatSubscriptionCountdown,
  getSubscriptionDurationMs,
} from '../data/nakondePlaces';
import type { SubscriptionPlan } from '../types';

interface SubscriptionCalendarProps {
  driverStatus: 'pending' | 'active' | 'blocked';
  subscriptionStatus: 'none' | 'pending' | 'code_issued' | 'active' | 'expired';
  subscriptionPlan?: 'none' | SubscriptionPlan;
  startDate?: number;
  endDate: number;
  nowMs: number;
  compact?: boolean;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDayMs(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function SubscriptionCalendar({
  driverStatus,
  subscriptionStatus,
  subscriptionPlan = 'weekly',
  startDate,
  endDate,
  nowMs,
  compact = false,
}: SubscriptionCalendarProps) {
  const [viewYear, setViewYear] = useState(() => new Date(endDate > 0 ? endDate : nowMs).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date(endDate > 0 ? endDate : nowMs).getMonth());

  useEffect(() => {
    const anchor = startDate && startDate > 0 ? startDate : endDate;
    if (anchor > 0) {
      const d = new Date(anchor);
      setViewYear(d.getFullYear());
      setViewMonth(d.getMonth());
    }
  }, [startDate, endDate]);

  const totalPlanDays = subscriptionPlan === 'monthly' ? 30 : 7;

  const inferredStartMs = useMemo(() => {
    if (startDate && startDate > 0) return startDate;
    if (endDate > 0) {
      return Math.max(
        0,
        endDate - getSubscriptionDurationMs(subscriptionPlan === 'monthly' ? 'monthly' : 'weekly')
      );
    }
    return 0;
  }, [startDate, endDate, subscriptionPlan]);

  const isActive = subscriptionStatus === 'active' && endDate > nowMs && driverStatus === 'active';
  const isExpiredOrBlocked =
    driverStatus === 'blocked' ||
    subscriptionStatus === 'expired' ||
    (subscriptionStatus === 'active' && endDate > 0 && endDate <= nowMs);

  const dayTracking = useMemo(() => {
    if (inferredStartMs <= 0 || endDate <= 0) {
      return {
        completedDays: 0,
        currentDay: 0,
        remainingDays: totalPlanDays,
      };
    }
    const elapsedMs = Math.max(0, Math.min(nowMs, endDate) - inferredStartMs);
    const completedDays = Math.min(totalPlanDays, Math.floor(elapsedMs / DAY_MS));
    const currentDay =
      nowMs >= endDate ? totalPlanDays : Math.min(totalPlanDays, completedDays + 1);
    const remainingDays = Math.max(0, totalPlanDays - completedDays);
    return { completedDays, currentDay, remainingDays };
  }, [inferredStartMs, endDate, nowMs, totalPlanDays]);

  const monthLabel = useMemo(
    () =>
      new Date(viewYear, viewMonth, 1).toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      }),
    [viewYear, viewMonth]
  );

  const days = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; dayStartMs: number; dayEndMs: number }> = [];
    for (let i = 0; i < firstDay; i++) {
      cells.push({ day: null, dayStartMs: 0, dayEndMs: 0 });
    }
    for (let d = 1; d <= totalDays; d++) {
      const ds = new Date(viewYear, viewMonth, d, 0, 0, 0, 0).getTime();
      const de = new Date(viewYear, viewMonth, d, 23, 59, 59, 999).getTime();
      cells.push({ day: d, dayStartMs: ds, dayEndMs: de });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const todayStart = startOfDayMs(nowMs);
  const endDayStart = endDate > 0 ? startOfDayMs(endDate) : 0;
  const planName =
    subscriptionPlan === 'monthly'
      ? 'Monthly Plan (30 Days)'
      : subscriptionPlan === 'weekly'
        ? 'Weekly Plan (7 Days)'
        : 'No Active Plan';

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  return (
    <div
      className={`rounded-2xl border bg-white ${
        isExpiredOrBlocked
          ? 'border-red-200'
          : isActive
            ? 'border-blue-200'
            : 'border-blue-100'
      } ${compact ? 'p-3' : 'p-4'} space-y-3`}
    >
      {/* Header + Countdown */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div
            className={`w-9 h-9 rounded-xl bg-white border flex items-center justify-center shrink-0 p-1 shadow-2xs ${
              isExpiredOrBlocked ? 'border-red-300' : 'border-blue-200'
            }`}
          >
            <RealIcon name="shield" alt="Subscription" tile={false} className="w-7 h-7" />
          </div>
          <div>
            <div className="text-xs font-extrabold text-blue-950">{planName}</div>
            <div className="text-[11px] text-slate-500">
              {endDate > 0
                ? `${new Date(inferredStartMs || endDate).toLocaleDateString()} → ${new Date(endDate).toLocaleDateString()}`
                : 'Awaiting plan activation'}
            </div>
          </div>
        </div>

        <div
          className={`text-right font-mono font-extrabold text-xs tabular-nums ${
            isExpiredOrBlocked
              ? 'text-red-700'
              : isActive
                ? 'text-emerald-700'
                : 'text-blue-700'
          }`}
        >
          {isActive ? (
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {formatSubscriptionCountdown(endDate, nowMs)}
            </span>
          ) : isExpiredOrBlocked ? (
            'EXPIRED · DEACTIVATED'
          ) : subscriptionStatus === 'pending' || subscriptionStatus === 'code_issued' ? (
            'AWAITING ADMIN ACTIVATION'
          ) : (
            'NOT STARTED'
          )}
        </div>
      </div>

      {/* Day Counter & Mark-Off Progress Tracker */}
      {(isActive || isExpiredOrBlocked) && endDate > 0 && (
        <div className="bg-blue-50/50 border border-blue-100 rounded-xl p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-extrabold text-blue-950">
              {isExpiredOrBlocked
                ? `Completed ${totalPlanDays}/${totalPlanDays} Days · Automatically Deactivated`
                : `Day ${dayTracking.currentDay} of ${totalPlanDays} · ${dayTracking.completedDays} marked off`}
            </span>
            <span className="font-mono font-bold text-blue-700 tabular-nums">
              {isExpiredOrBlocked ? '0 days left' : `${dayTracking.remainingDays} days left`}
            </span>
          </div>

          <div
            className={`grid gap-1 ${
              totalPlanDays <= 7 ? 'grid-cols-7' : 'grid-cols-10'
            }`}
          >
            {Array.from({ length: totalPlanDays }, (_, idx) => {
              const dayNum = idx + 1;
              const isMarkedOff =
                isExpiredOrBlocked || dayNum <= dayTracking.completedDays;
              const isCurrentDay =
                !isExpiredOrBlocked && dayNum === dayTracking.currentDay;
              return (
                <div
                  key={dayNum}
                  title={
                    isMarkedOff
                      ? `Day ${dayNum}: Marked off (Completed)`
                      : isCurrentDay
                        ? `Day ${dayNum}: Active Today`
                        : `Day ${dayNum}: Upcoming`
                  }
                  className={`h-6 rounded-md text-[10px] font-mono font-bold flex items-center justify-center gap-0.5 tabular-nums ${
                    isMarkedOff
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 line-through'
                      : isCurrentDay
                        ? 'bg-blue-700 text-white ring-2 ring-blue-300'
                        : 'bg-white text-blue-900 border border-blue-200'
                  }`}
                >
                  {isMarkedOff ? <Check className="w-2.5 h-2.5 shrink-0" /> : null}
                  <span>{dayNum}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Month Controls */}
      <div className="flex items-center justify-between border-t border-blue-50 pt-2.5">
        <span className="text-xs font-bold text-blue-950">{monthLabel}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Previous month"
            className="w-7 h-7 rounded-lg border border-blue-100 hover:bg-blue-50 flex items-center justify-center text-blue-900"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="Next month"
            className="w-7 h-7 rounded-lg border border-blue-100 hover:bg-blue-50 flex items-center justify-center text-blue-900"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((wd) => (
          <div key={wd} className="text-[10px] font-bold text-slate-400 py-0.5">
            {wd}
          </div>
        ))}
        {days.map((cell, idx) => {
          if (!cell.day) {
            return <div key={`empty-${idx}`} className="h-7" />;
          }
          const isToday = cell.dayStartMs === todayStart;
          const isCovered =
            inferredStartMs > 0 &&
            endDate > 0 &&
            cell.dayEndMs >= inferredStartMs &&
            cell.dayStartMs <= endDate;
          const isDayPassed =
            isCovered && (isExpiredOrBlocked || cell.dayEndMs < todayStart);
          const isExpiryDay = endDayStart > 0 && cell.dayStartMs === endDayStart;

          let cellClass = 'text-slate-700 hover:bg-blue-50';
          if (isCovered) {
            if (isExpiredOrBlocked) {
              cellClass = 'bg-red-100 text-red-800 font-bold line-through';
            } else if (isDayPassed) {
              cellClass =
                'bg-emerald-100 text-emerald-800 font-bold border border-emerald-300 line-through';
            } else if (isExpiryDay) {
              cellClass = 'bg-emerald-600 text-white font-extrabold';
            } else {
              cellClass = 'bg-blue-600 text-white font-bold';
            }
          }

          return (
            <div
              key={`day-${cell.day}`}
              className={`h-7 rounded-lg text-[11px] flex items-center justify-center gap-0.5 tabular-nums transition-colors ${cellClass} ${
                isToday ? 'ring-2 ring-blue-950 ring-offset-1' : ''
              }`}
              title={
                isDayPassed
                  ? 'Marked off (Day completed)'
                  : isExpiryDay
                    ? `Expires ${new Date(endDate).toLocaleString()}`
                    : isCovered
                      ? 'Active subscription day'
                      : undefined
              }
            >
              {isDayPassed && !isExpiredOrBlocked && (
                <Check className="w-2.5 h-2.5 shrink-0" />
              )}
              <span>{cell.day}</span>
            </div>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-500 pt-1 border-t border-blue-50">
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded bg-emerald-100 border border-emerald-400 inline-block" />{' '}
          Marked Off
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded bg-blue-600 inline-block" /> Remaining Days
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded bg-emerald-600 inline-block" /> Expiry Day
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded border-2 border-blue-950 inline-block" /> Today
        </span>
      </div>
    </div>
  );
}
