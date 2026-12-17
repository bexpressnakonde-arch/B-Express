import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Crosshair, Loader2, MapPin, Search, Sparkles, X } from 'lucide-react';
import { RealIcon } from './RealIcon';
import {
  LOCAL_GOOGLE_MAPS_KEYWORDS,
  NAKONDE_BOUNDS,
  NAKONDE_PLACES,
} from '../data/nakondePlaces';
import type { NakondePlace } from '../types';

export interface SelectedLocation {
  name: string;
  lat: number;
  lng: number;
  zone?: NakondePlace['zone'];
  category?: string;
}

interface AutocompleteCandidate {
  id: string;
  mainText: string;
  secondaryText: string;
  prediction: google.maps.places.PlacePrediction;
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

const HAS_GOOGLE_MAPS_KEY = Boolean((import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim());

function RemotePlacesBridge({
  onLibraryReady,
}: {
  onLibraryReady: (lib: google.maps.PlacesLibrary | null) => void;
}) {
  const placesLib = useMapsLibrary('places');
  useEffect(() => {
    onLibraryReady(placesLib);
  }, [placesLib, onLibraryReady]);
  return null;
}

function buildLocalTextQuery(raw: string): string {
  const lower = raw.toLowerCase();
  const hasGeoContext =
    lower.includes('nakonde') ||
    lower.includes('zambia') ||
    lower.includes('tanzania') ||
    lower.includes('tunduma') ||
    lower.includes('isoka') ||
    lower.includes('chinsali') ||
    lower.includes('mbala') ||
    lower.includes('kasama') ||
    lower.includes('mbeya');
  return hasGeoContext ? raw : `${raw}, Nakonde`;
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
  const [placesLib, setPlacesLib] = useState<google.maps.PlacesLibrary | null>(null);
  const [queryText, setQueryText] = useState(value?.name ?? '');
  const [isOpen, setIsOpen] = useState(false);
  const [autocompleteItems, setAutocompleteItems] = useState<AutocompleteCandidate[]>([]);
  const [remotePlaces, setRemotePlaces] = useState<SelectedLocation[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [resolvingPredictionId, setResolvingPredictionId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const internalInputRef = useRef<HTMLInputElement | null>(null);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const requestSeqRef = useRef(0);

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

  // Keyword engine focused first on Nakonde areas & landmarks
  const localMatches = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return NAKONDE_PLACES.slice(0, 8);
    return NAKONDE_PLACES.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [queryText]);

  // Local Nakonde Google Maps keywords (e.g., Katozi, Ntindi, Wulondo Checkpoint, Ikawa, Mwenzo)
  const matchingLocalKeywords = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return [...LOCAL_GOOGLE_MAPS_KEYWORDS];
    return LOCAL_GOOGLE_MAPS_KEYWORDS.filter((kw) => kw.toLowerCase().includes(q));
  }, [queryText]);

  // Modern Places API (New): AutocompleteSuggestion + Place.searchByText biased to Nakonde
  // Recognizes local Nakonde keywords (Katozi, Ntindi, Wulondo Checkpoint, small shops, etc.)
  // as well as neighboring towns across Zambia & Tanzania border.
  useEffect(() => {
    const trimmed = queryText.trim();
    if (!isOpen || !placesLib || trimmed.length < 2) {
      setAutocompleteItems([]);
      setRemotePlaces([]);
      setSearchingRemote(false);
      return;
    }

    const reqId = ++requestSeqRef.current;
    const timer = window.setTimeout(async () => {
      setSearchingRemote(true);
      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }

        const localQuery = buildLocalTextQuery(trimmed);

        const [autoRes, textResLocal] = await Promise.allSettled([
          placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: trimmed,
            locationBias: NAKONDE_BOUNDS,
            includedRegionCodes: ['zm', 'tz'],
            language: 'en',
            region: 'zm',
            sessionToken: sessionTokenRef.current,
            internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
          }),
          placesLib.Place.searchByText({
            textQuery: localQuery,
            locationBias: NAKONDE_BOUNDS,
            fields: ['displayName', 'location', 'formattedAddress', 'primaryTypeDisplayName'],
            maxResultCount: 8,
          }),
        ]);

        if (reqId !== requestSeqRef.current) return;

        // Parse Autocomplete predictions (great for partial & local keywords like Katozi, Ntindi, Wulondo)
        const nextPredictions: AutocompleteCandidate[] = [];
        const seenPredictionNames = new Set<string>();
        if (autoRes.status === 'fulfilled') {
          for (const suggestion of autoRes.value.suggestions ?? []) {
            const pred = suggestion.placePrediction;
            if (!pred) continue;
            const mainText = pred.mainText?.text?.trim() || pred.text?.text?.trim() || '';
            const secondaryText = pred.secondaryText?.text?.trim() || 'Google Maps Place';
            if (!mainText || seenPredictionNames.has(mainText.toLowerCase())) continue;
            seenPredictionNames.add(mainText.toLowerCase());
            nextPredictions.push({
              id: pred.placeId || `${mainText}-${nextPredictions.length}`,
              mainText,
              secondaryText,
              prediction: pred,
            });
          }
        } else {
          const msg = autoRes.reason instanceof Error ? autoRes.reason.message : String(autoRes.reason);
          if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
        }

        // Parse Text Search results; if Nakonde-scoped query found nothing, retry broader query
        let rawPlaces: google.maps.places.Place[] = [];
        if (textResLocal.status === 'fulfilled' && (textResLocal.value.places?.length ?? 0) > 0) {
          rawPlaces = textResLocal.value.places ?? [];
        } else {
          if (textResLocal.status === 'rejected') {
            const msg =
              textResLocal.reason instanceof Error
                ? textResLocal.reason.message
                : String(textResLocal.reason);
            if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
              window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            }
          }
          if (localQuery !== trimmed) {
            try {
              const fallbackRes = await placesLib.Place.searchByText({
                textQuery: trimmed,
                locationBias: NAKONDE_BOUNDS,
                fields: ['displayName', 'location', 'formattedAddress', 'primaryTypeDisplayName'],
                maxResultCount: 6,
              });
              if (reqId !== requestSeqRef.current) return;
              rawPlaces = fallbackRes.places ?? [];
            } catch {
              // ignore fallback error
            }
          }
        }

        const seenNames = new Set(localMatches.map((m) => m.name.toLowerCase()));
        const validResults: SelectedLocation[] = [];
        for (const p of rawPlaces) {
          const lat = p.location?.lat();
          const lng = p.location?.lng();
          const displayName = p.displayName?.trim() || trimmed;
          if (
            typeof lat === 'number' &&
            typeof lng === 'number' &&
            !seenNames.has(displayName.toLowerCase())
          ) {
            seenNames.add(displayName.toLowerCase());
            validResults.push({
              name: displayName,
              lat,
              lng,
              category: p.formattedAddress || p.primaryTypeDisplayName || 'Google Maps Marking',
            });
          }
        }

        setAutocompleteItems(nextPredictions.slice(0, 6));
        setRemotePlaces(validResults);
      } catch (err: unknown) {
        if (reqId !== requestSeqRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setAutocompleteItems([]);
        setRemotePlaces([]);
      } finally {
        if (reqId === requestSeqRef.current) {
          setSearchingRemote(false);
        }
      }
    }, 240);

    return () => window.clearTimeout(timer);
  }, [queryText, isOpen, placesLib, localMatches]);

  const handleSelectPrediction = async (candidate: AutocompleteCandidate) => {
    setResolvingPredictionId(candidate.id);
    try {
      const place = candidate.prediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'location', 'formattedAddress', 'primaryTypeDisplayName'],
      });
      // Session concludes after fetchFields -> reset token for next search session
      sessionTokenRef.current = null;
      const lat = place.location?.lat();
      const lng = place.location?.lng();
      if (typeof lat === 'number' && typeof lng === 'number') {
        const finalName = place.displayName?.trim() || candidate.mainText;
        onSelect({
          name: finalName,
          lat,
          lng,
          category:
            place.formattedAddress ||
            place.primaryTypeDisplayName ||
            candidate.secondaryText ||
            'Google Maps Place',
        });
        setQueryText(finalName);
        setIsOpen(false);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    } finally {
      setResolvingPredictionId(null);
    }
  };

  const handleQuickKeywordTap = (keyword: string) => {
    const exactKnown = NAKONDE_PLACES.find(
      (p) => p.name.toLowerCase() === keyword.toLowerCase()
    );
    if (exactKnown) {
      onSelect({
        name: exactKnown.name,
        lat: exactKnown.lat,
        lng: exactKnown.lng,
        zone: exactKnown.zone,
        category: exactKnown.category,
      });
      setQueryText(exactKnown.name);
      setIsOpen(false);
      return;
    }

    // Trigger live Google Maps Places API (New) search for local Nakonde keywords (Katozi, Ntindi, Wulondo Checkpoint, etc.)
    setQueryText(keyword);
    setIsOpen(true);
    internalInputRef.current?.focus();
  };

  const isGreen = accent === 'dropoff';
  const noResults =
    queryText.trim().length >= 2 &&
    !searchingRemote &&
    localMatches.length === 0 &&
    autocompleteItems.length === 0 &&
    remotePlaces.length === 0;

  return (
    <div ref={containerRef} className="relative">
      {HAS_GOOGLE_MAPS_KEY && <RemotePlacesBridge onLibraryReady={setPlacesLib} />}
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
              setAutocompleteItems([]);
              setRemotePlaces([]);
              sessionTokenRef.current = null;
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

      {/* Quick Local Google Maps Keyword Helpers (Katozi, Ntindi, Wulondo Checkpoint, etc.) */}
      {showLocalKeywordHints && !value && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 inline-flex items-center gap-1 mr-0.5">
            <Sparkles className="w-3 h-3" />
            Local Keywords:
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
          {/* Optional Current Location Permission Action */}
          {onUseCurrentLocation && (
            <button
              type="button"
              onClick={() => {
                onUseCurrentLocation();
                setIsOpen(false);
              }}
              className="w-full text-left px-3.5 py-2.5 bg-blue-50/70 hover:bg-blue-100/70 flex items-center gap-2.5 transition-colors"
            >
              <span className="w-6 h-6 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                <Crosshair className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-extrabold text-blue-950">
                  {currentLocationLoading
                    ? 'Asking Location Permission...'
                    : 'Allow & Pin My Current Location (Optional)'}
                </div>
                <div className="text-[11px] text-blue-700">
                  Or type where you are below instead of using GPS
                </div>
              </div>
            </button>
          )}

          {/* Live Google Maps Autocomplete Predictions (Best for Katozi, Ntindi, Wulondo Checkpoint, etc.) */}
          {autocompleteItems.length > 0 && (
            <div>
              <div className="px-3.5 py-1.5 bg-emerald-50 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                Google Maps Suggestions (Local Areas &amp; Small Markings)
              </div>
              {autocompleteItems.map((item) => {
                const isResolving = resolvingPredictionId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={Boolean(resolvingPredictionId)}
                    onClick={() => handleSelectPrediction(item)}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50/70 flex items-start gap-2.5 transition-colors border-t border-emerald-50 disabled:opacity-60"
                  >
                    <span className="w-5 h-5 rounded-md bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                      {isResolving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <MapPin className="w-3.5 h-3.5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {item.mainText}
                      </div>
                      <div className="text-xs text-slate-500 truncate">{item.secondaryText}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Live Google Maps Text Search Results (Nakonde-focused + Neighboring Towns) */}
          {remotePlaces.length > 0 && (
            <div>
              <div className="px-3.5 py-1.5 bg-emerald-50/70 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                Google Maps Places &amp; Checkpoints
              </div>
              {remotePlaces.map((rp, idx) => (
                <button
                  key={`${rp.name}-${idx}`}
                  type="button"
                  onClick={() => {
                    onSelect(rp);
                    setQueryText(rp.name);
                    setIsOpen(false);
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50/60 flex items-start gap-2.5 transition-colors border-t border-emerald-50"
                >
                  <span className="w-5 h-5 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5">
                    <MapPin className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 truncate">{rp.name}</div>
                    <div className="text-xs text-slate-500 truncate">
                      {rp.category || 'Google Maps Place'}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Local Nakonde Keyword Quick-Search Chips inside dropdown */}
          {matchingLocalKeywords.length > 0 && queryText.trim().length < 2 && (
            <div className="px-3.5 py-2.5 bg-emerald-50/30">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 mb-1.5">
                Tap Local Nakonde Keywords on Google Maps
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

          {/* Nakonde Keyword Areas */}
          {localMatches.length > 0 && (
            <div>
              <div className="px-3.5 py-1.5 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-blue-800">
                Nakonde Town &amp; Border Key Points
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

          {searchingRemote && (
            <div className="px-3.5 py-3 text-xs text-emerald-800 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>Searching Google Maps for &ldquo;{queryText.trim()}&rdquo; near Nakonde...</span>
            </div>
          )}

          {noResults && (
            <div className="px-3.5 py-3 text-xs text-slate-600">
              No matching places found yet. Try another local keyword (e.g. Katozi, Ntindi, Wulondo Checkpoint) or tap directly on Google Maps.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
