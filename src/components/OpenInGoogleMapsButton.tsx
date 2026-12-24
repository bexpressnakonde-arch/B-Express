import { useState } from 'react';
import { ExternalLink, Loader2, MapPin } from 'lucide-react';
import { isValidGeoCoord } from '../utils/phoneLocation';

interface OpenInGoogleMapsButtonProps {
  /** Optional fallback coordinates if browser geolocation is denied or unavailable */
  fallbackCoords?: { lat: number; lng: number } | null;
  /** Compact pill/button styling for tight toolbars */
  compact?: boolean;
  className?: string;
}

/**
 * Button labeled "Open My Location in Google Maps".
 * When clicked, uses the browser's Geolocation API to grab live latitude and longitude,
 * formats them into a Google Maps query link (`https://www.google.com/maps?q=LAT,LNG`),
 * and opens it directly for the user.
 */
export function OpenInGoogleMapsButton({
  fallbackCoords = null,
  compact = false,
  className = '',
}: OpenInGoogleMapsButtonProps) {
  const [locating, setLocating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [readyLink, setReadyLink] = useState<string | null>(null);
  const [lastCoords, setLastCoords] = useState<{ lat: number; lng: number } | null>(null);

  const openGoogleMapsUrl = (lat: number, lng: number) => {
    const mapsUrl = `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
    setReadyLink(mapsUrl);
    setLastCoords({ lat, lng });
    setErrorMsg(null);

    // Open directly via a clean anchor click (avoids window.open / window.alert)
    try {
      const anchor = document.createElement('a');
      anchor.href = mapsUrl;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      window.setTimeout(() => {
        if (anchor.parentNode) {
          anchor.parentNode.removeChild(anchor);
        }
      }, 100);
    } catch {
      // Fallback anchor stays visible inline below if browser blocks programmatic click
    }
  };

  const handleClick = () => {
    setErrorMsg(null);
    setReadyLink(null);
    setLastCoords(null);

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      if (fallbackCoords && isValidGeoCoord(fallbackCoords)) {
        openGoogleMapsUrl(fallbackCoords.lat, fallbackCoords.lng);
        return;
      }
      setErrorMsg('Browser geolocation is not supported on this device.');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        openGoogleMapsUrl(position.coords.latitude, position.coords.longitude);
      },
      () => {
        // Quick network/Wi-Fi fallback before reporting error
        navigator.geolocation.getCurrentPosition(
          (position) => {
            setLocating(false);
            openGoogleMapsUrl(position.coords.latitude, position.coords.longitude);
          },
          () => {
            setLocating(false);
            if (fallbackCoords && isValidGeoCoord(fallbackCoords)) {
              openGoogleMapsUrl(fallbackCoords.lat, fallbackCoords.lng);
              return;
            }
            setErrorMsg('Allow Location permission in your browser to open Google Maps.');
          },
          { enableHighAccuracy: false, maximumAge: 15000, timeout: 6000 }
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 }
    );
  };

  return (
    <div className={`inline-flex flex-col ${compact ? '' : 'w-full sm:w-auto'} gap-1`}>
      <button
        type="button"
        onClick={handleClick}
        disabled={locating}
        title="Grab your live browser latitude & longitude and open directly in Google Maps"
        className={
          className ||
          (compact
            ? 'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-[11px] font-extrabold shadow-md border border-white/80 transition-colors whitespace-nowrap'
            : 'min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors whitespace-nowrap')
        }
      >
        {locating ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
        ) : (
          <MapPin className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>{locating ? 'Locating...' : 'Open My Location in Google Maps'}</span>
        {!locating && <ExternalLink className="w-3 h-3 shrink-0 opacity-90" />}
      </button>
      {errorMsg && (
        <span className="text-[10.5px] font-semibold text-red-700 bg-white/95 rounded-md px-2 py-0.5 shadow-xs">
          {errorMsg}
        </span>
      )}
      {readyLink && !errorMsg && (
        <a
          href={readyLink}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[10.5px] font-bold text-blue-800 bg-white/95 border border-blue-200 rounded-lg hover:bg-blue-50 inline-flex items-center gap-1 px-2 py-1 shadow-xs w-fit"
        >
          <span>
            {lastCoords
              ? `Open ${lastCoords.lat.toFixed(5)}, ${lastCoords.lng.toFixed(5)} in Google Maps`
              : 'Tap to open in Google Maps'}
          </span>
          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
        </a>
      )}
    </div>
  );
}
