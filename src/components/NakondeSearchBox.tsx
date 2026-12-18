import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Crosshair, MapPin, Search, X } from 'lucide-react';
import { RealIcon } from './RealIcon';
import {
  LOCAL_GOOGLE_MAPS_KEYWORDS,
  NAKONDE_PLACES,
} from '../data/nakondePlaces';
import {
  createPhoneLocationFix,
  parseWhatsAppLocationText,
} from '../utils/phoneLocation';
import type { NakondePlace } from '../types';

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
}: NakondeSearchBoxProps) {
  const [queryText, setQueryText] = useState(value?.name ?? '');
  const [isOpen, setIsOpen] = useState(false);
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

  // Keyword engine focused on Nakonde areas, checkpoints, small markings & border towns
  const localMatches = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return NAKONDE_PLACES.slice(0, 10);
    return NAKONDE_PLACES.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.zone.toLowerCase().includes(q)
    );
  }, [queryText]);

  const parsedWhatsAppFix = useMemo(() => {
    const coords = parseWhatsAppLocationText(queryText);
    if (!coords) return null;
    return createPhoneLocationFix(coords.lat, coords.lng, { source: 'whatsapp_link' });
  }, [queryText]);

  const matchingLocalKeywords = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return [...LOCAL_GOOGLE_MAPS_KEYWORDS];
    return LOCAL_GOOGLE_MAPS_KEYWORDS.filter((kw) => kw.toLowerCase().includes(q));
  }, [queryText]);

  const handleQuickKeywordTap = (keyword: string) => {
    const kwLower = keyword.toLowerCase();
    const matched =
      NAKONDE_PLACES.find((p) => p.name.toLowerCase() === kwLower) ||
      NAKONDE_PLACES.find((p) => p.name.toLowerCase().includes(kwLower));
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

  const isGreen = accent === 'dropoff';
  const noResults = !parsedWhatsAppFix && queryText.trim().length >= 2 && localMatches.length === 0;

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
          {parsedWhatsAppFix && (
            <button
              type="button"
              onClick={() => {
                onSelect({
                  name: parsedWhatsAppFix.label,
                  lat: parsedWhatsAppFix.lat,
                  lng: parsedWhatsAppFix.lng,
                  zone: parsedWhatsAppFix.zone,
                  category: 'WhatsApp Location Pin',
                });
                setQueryText(parsedWhatsAppFix.label);
                setIsOpen(false);
              }}
              className="w-full text-left px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 flex items-center gap-2.5 transition-colors"
            >
              <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <MapPin className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-extrabold text-emerald-950 truncate">
                  Pin {parsedWhatsAppFix.label}
                </div>
                <div className="text-[11px] font-mono text-emerald-800">
                  {parsedWhatsAppFix.lat.toFixed(6)}, {parsedWhatsAppFix.lng.toFixed(6)}
                </div>
              </div>
            </button>
          )}

          {onUseCurrentLocation && (
            <button
              type="button"
              onClick={() => {
                onUseCurrentLocation();
                setIsOpen(false);
              }}
              className="w-full text-left px-3.5 py-2.5 bg-emerald-50/70 hover:bg-emerald-100/70 flex items-center gap-2.5 transition-colors"
            >
              <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Crosshair className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-extrabold text-emerald-950">
                  {currentLocationLoading
                    ? 'Pulling Phone GPS Location...'
                    : 'Share Current Location (Phone GPS · WhatsApp Style)'}
                </div>
                <div className="text-[11px] text-emerald-800">
                  Pull exact phone GPS, share on WhatsApp, or paste a WhatsApp location link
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

          {noResults && (
            <div className="px-3.5 py-3 text-xs text-slate-600 flex items-start gap-2">
              <MapPin className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <span>
                No saved landmark matched &ldquo;{queryText.trim()}&rdquo;. Try Katozi, Ntindi, Wulondo Checkpoint, Nakonde Market, or tap any exact spot directly on the map.
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
