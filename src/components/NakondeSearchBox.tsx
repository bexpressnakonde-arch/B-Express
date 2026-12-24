import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Crosshair, MapPin, Search, X } from 'lucide-react';
import { RealIcon } from './RealIcon';
import {
  LOCAL_GOOGLE_MAPS_KEYWORDS,
} from '../data/nakondePlaces';
import { useResolvedMapCartography } from '../hooks/useMapCartography';
import {
  parseWhatsAppLocationText,
  searchWorldPlaces,
  type WorldPlaceResult,
} from '../utils/phoneLocation';
import { submitMissingLocationRequest } from '../utils/locationRequests';
import type { LatLngLiteral, NakondePlace } from '../types';

export interface SelectedLocation {
  name: string;
  lat: number;
  lng: number;
  zone?: NakondePlace['zone'];
  category?: string;
}

interface NakondeSearchBoxProps {
  label: string;
  placeholder: string;
  value: SelectedLocation | null;
  onSelect: (loc: SelectedLocation) => void;
  onClear?: () => void;
  onUseCurrentLocation?: () => void;
  currentLocationLoading?: boolean;
  accent?: 'pickup' | 'dropoff';
  inputRef?: RefObject<HTMLInputElement | null>;
  showLocalKeywordHints?: boolean;
  nearCoords?: LatLngLiteral | null;
  missingLocationRole?: 'customer' | 'driver';
}

export function NakondeSearchBox({
  label,
  placeholder,
  value,
  onSelect,
  onClear,
  onUseCurrentLocation,
  currentLocationLoading = false,
  accent = 'dropoff',
  inputRef,
  showLocalKeywordHints = accent === 'dropoff',
  nearCoords = null,
  missingLocationRole = 'customer',
}: NakondeSearchBoxProps) {
  const [queryText, setQueryText] = useState(value?.name ?? '');
  const [isOpen, setIsOpen] = useState(false);
  const [worldMatches, setWorldMatches] = useState<WorldPlaceResult[]>([]);
  const [searchingWorld, setSearchingWorld] = useState(false);
  const [notifyingAdmin, setNotifyingAdmin] = useState(false);
  const [notifiedAdminQuery, setNotifiedAdminQuery] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const internalInputRef = useRef<HTMLInputElement | null>(null);

  const setCombinedInputRef = useCallback(
    (node: HTMLInputElement | null) => {
      internalInputRef.current = node;
      if (inputRef && 'current' in inputRef) {
        (inputRef as { current: HTMLInputElement | null }).current = node;
      }
    },
    [inputRef]
  );

  useEffect(() => {
    setQueryText(value?.name ?? '');
  }, [value?.name]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const { places: resolvedPlaces } = useResolvedMapCartography();

  // Merge Admin-edited places, custom places, and built-in Nakonde landmarks
  const localMatches = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return resolvedPlaces.slice(0, 12);
    return resolvedPlaces.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.zone.toLowerCase().includes(q)
    );
  }, [queryText, resolvedPlaces]);

  const matchingLocalKeywords = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return [...LOCAL_GOOGLE_MAPS_KEYWORDS];
    return LOCAL_GOOGLE_MAPS_KEYWORDS.filter((kw) => kw.toLowerCase().includes(q));
  }, [queryText]);

  const handleQuickKeywordTap = (keyword: string) => {
    const kwLower = keyword.toLowerCase();
    const matched =
      resolvedPlaces.find((p) => p.name.toLowerCase() === kwLower) ||
      resolvedPlaces.find((p) => p.name.toLowerCase().includes(kwLower));
    if (matched) {
      onSelect({
        name: matched.name,
        lat: matched.lat,
        lng: matched.lng,
        zone: matched.zone,
        category: matched.category,
      });
      setQueryText(matched.name);
      setIsOpen(false);
      return;
    }

    setQueryText(keyword);
    setIsOpen(true);
    internalInputRef.current?.focus();
  };

  // Debounced worldwide real-place search (e.g. Windsor, Lusaka, any street or town)
  useEffect(() => {
    const trimmed = queryText.trim();
    if (!isOpen || trimmed.length < 2 || parseWhatsAppLocationText(trimmed)) {
      setWorldMatches([]);
      setSearchingWorld(false);
      return;
    }
    const controller = new AbortController();
    setSearchingWorld(true);
    const timer = window.setTimeout(() => {
      void searchWorldPlaces(trimmed, nearCoords, controller.signal).then((items) => {
        if (!controller.signal.aborted) {
          setWorldMatches(items);
          setSearchingWorld(false);
        }
      });
    }, 340);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [queryText, isOpen, nearCoords?.lat, nearCoords?.lng]);

  const isGreen = accent === 'dropoff';
  const trimmedQuery = queryText.trim();
  const missingFromSystem =
    !searchingWorld &&
    trimmedQuery.length >= 2 &&
    !parseWhatsAppLocationText(trimmedQuery) &&
    localMatches.length === 0;
  const noResults = missingFromSystem && worldMatches.length === 0;

  // Automatically alert Admin when a logged-in user searches a place not in our system
  useEffect(() => {
    if (!isOpen || !noResults) return;
    if (notifiedAdminQuery?.toLowerCase() === trimmedQuery.toLowerCase()) return;
    const timer = window.setTimeout(() => {
      void submitMissingLocationRequest({
        queryText: trimmedQuery,
        role: missingLocationRole,
        suggestedCoords: nearCoords,
      }).then((res) => {
        if (res.ok) {
          setNotifiedAdminQuery(trimmedQuery);
        }
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [isOpen, noResults, trimmedQuery, nearCoords, notifiedAdminQuery, missingLocationRole]);

  const handleManualNotifyAdmin = async () => {
    if (trimmedQuery.length < 2 || notifyingAdmin) return;
    setNotifyingAdmin(true);
    try {
      const res = await submitMissingLocationRequest({
        queryText: trimmedQuery,
        role: missingLocationRole,
        suggestedCoords: nearCoords,
      });
      if (res.ok) {
        setNotifiedAdminQuery(trimmedQuery);
      }
    } finally {
      setNotifyingAdmin(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <label
        className={`block text-xs font-bold mb-1 ${
          isGreen ? 'text-emerald-900' : 'text-blue-950/80'
        }`}
      >
        {label}
      </label>
      <div className="relative flex items-center">
        <span
          className={`absolute left-3 w-2.5 h-2.5 rounded-full ${
            isGreen
              ? 'bg-emerald-600 ring-2 ring-emerald-200'
              : 'bg-blue-600 ring-2 ring-blue-200'
          }`}
        />
        <input
          ref={setCombinedInputRef}
          type="text"
          value={queryText}
          placeholder={placeholder}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQueryText(e.target.value);
            setIsOpen(true);
          }}
          className={`w-full min-h-[44px] pl-8 pr-9 py-2.5 rounded-xl text-sm font-medium text-slate-900 placeholder:text-slate-400 outline-none transition-colors border ${
            isGreen
              ? 'bg-emerald-50/40 focus:bg-white border-emerald-300 focus:border-emerald-600'
              : 'bg-blue-50/50 focus:bg-white border-blue-200 focus:border-blue-600'
          }`}
        />
        {queryText ? (
          <button
            type="button"
            aria-label={`Clear ${label}`}
            onClick={() => {
              setQueryText('');
              onClear?.();
              setIsOpen(true);
            }}
            className="absolute right-2 p-1.5 text-slate-400 hover:text-blue-900 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <Search
            className={`absolute right-3 w-4 h-4 pointer-events-none ${
              isGreen ? 'text-emerald-500' : 'text-blue-400'
            }`}
          />
        )}
      </div>

      {/* Quick Local Keyword Helpers (Katozi, Ntindi, Wulondo Checkpoint, etc.) */}
      {showLocalKeywordHints && !value && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-emerald-800 mr-0.5">
            Local areas:
          </span>
          {LOCAL_GOOGLE_MAPS_KEYWORDS.slice(0, 6).map((kw) => (
            <button
              key={kw}
              type="button"
              onClick={() => handleQuickKeywordTap(kw)}
              className="px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-600 hover:text-white border border-emerald-200 text-emerald-900 text-[11px] font-bold transition-colors"
            >
              {kw}
            </button>
          ))}
        </div>
      )}

      {isOpen && (
        <div className="absolute left-0 right-0 mt-1.5 bg-white border border-blue-200 rounded-xl shadow-xl z-40 max-h-80 overflow-y-auto divide-y divide-blue-50">
          {onUseCurrentLocation && (
            <button
              type="button"
              onClick={() => {
                onUseCurrentLocation();
                setIsOpen(false);
              }}
              className="w-full text-left px-3.5 py-2.5 bg-emerald-50/80 hover:bg-emerald-100/80 flex items-center gap-2.5 transition-colors"
            >
              <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Crosshair className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-extrabold text-emerald-950">
                  {currentLocationLoading
                    ? 'Synchronizing GPS...'
                    : 'Synchronize GPS (Auto Live Location)'}
                </div>
                <div className="text-[11px] text-emerald-800">
                  Automatically locks onto your phone GPS &amp; Google Maps live navigation
                </div>
              </div>
            </button>
          )}

          {matchingLocalKeywords.length > 0 && queryText.trim().length < 2 && (
            <div className="px-3.5 py-2.5 bg-emerald-50/30">
              <div className="text-[11px] font-bold text-emerald-800 mb-1.5">
                Quick Nakonde Local Points
              </div>
              <div className="flex flex-wrap gap-1.5">
                {matchingLocalKeywords.map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => handleQuickKeywordTap(kw)}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-600 hover:text-white border border-emerald-200 text-emerald-950 text-xs font-bold transition-colors"
                  >
                    {kw}
                  </button>
                ))}
              </div>
            </div>
          )}

          {localMatches.length > 0 && (
            <div>
              <div className="px-3.5 py-1.5 bg-slate-50 text-[11px] font-bold text-blue-800">
                Nakonde Town, Checkpoints &amp; Border Places
              </div>
              {localMatches.map((place) => (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => {
                    onSelect({
                      name: place.name,
                      lat: place.lat,
                      lng: place.lng,
                      zone: place.zone,
                      category: place.category,
                    });
                    setQueryText(place.name);
                    setIsOpen(false);
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50 flex items-start gap-2.5 transition-colors border-t border-blue-50/70"
                >
                  <RealIcon name="mapPin" alt="Place" className="w-5 h-5 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {place.name}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      {place.category} · {place.description}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {worldMatches.length > 0 && (
            <div>
              <div className="px-3.5 py-1.5 bg-emerald-50/70 text-[11px] font-bold text-emerald-800">
                Real-World Streets, Towns &amp; Locations
              </div>
              {worldMatches.map((place) => (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => {
                    const displayLabel = place.subtitle
                      ? `${place.name}, ${place.subtitle.split(',')[0].trim()}`
                      : place.name;
                    onSelect({
                      name: displayLabel.slice(0, 150),
                      lat: place.lat,
                      lng: place.lng,
                      category: 'Live Map Place',
                    });
                    setQueryText(displayLabel.slice(0, 150));
                    setIsOpen(false);
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50 flex items-start gap-2.5 transition-colors border-t border-emerald-50"
                >
                  <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {place.name}
                    </div>
                    <div className="text-xs text-slate-500 truncate">{place.subtitle}</div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {searchingWorld && localMatches.length === 0 && (
            <div className="px-3.5 py-2.5 text-xs text-blue-700 font-semibold">
              Searching map locations for &ldquo;{queryText.trim()}&rdquo;...
            </div>
          )}

          {missingFromSystem && (
            <div className="px-3.5 py-3 bg-amber-50/80 text-xs text-slate-700 space-y-2">
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  {notifiedAdminQuery?.toLowerCase() === trimmedQuery.toLowerCase() ? (
                    <>
                      <strong>Admin notified!</strong> &ldquo;{trimmedQuery}&rdquo; has been sent to Admin to add to the Nakonde map.
                    </>
                  ) : (
                    <>
                      &ldquo;{trimmedQuery}&rdquo; is not in the B-Express map yet. Notify Admin to add it or tap the exact spot on the map.
                    </>
                  )}
                </span>
              </div>
              {notifiedAdminQuery?.toLowerCase() !== trimmedQuery.toLowerCase() && (
                <button
                  type="button"
                  disabled={notifyingAdmin}
                  onClick={() => void handleManualNotifyAdmin()}
                  className="w-full min-h-[36px] px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-extrabold text-xs transition-colors disabled:opacity-60"
                >
                  {notifyingAdmin
                    ? 'Notifying Admin...'
                    : `Request Admin to Add "${trimmedQuery}"`}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
