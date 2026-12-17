# B-Express Nakonde

Ride-hailing platform connecting riders, Admin-verified motorbike and car drivers, promo creators, and live dispatch across Nakonde Town, ZRA Border, Tunduma, TAZARA, and neighboring towns — powered by open Google Maps, Current Location directions, and spoken turn-by-turn voice navigation.

## Key Features

- **Open Google Maps Navigation**: Freely explore Nakonde and neighboring towns with clickable native Google Maps small markings and POIs.
- **Nakonde-Focused Keyword Search**: Prioritizes Nakonde areas while also finding small Google Maps places and neighboring towns.
- **Current Location & Live Voice Directions**: Requests location permission, displays the **Current Location** tab (`From → To`), speaks start and left/right turn directions, switches automatically on the customer's screen when a motorbike or car picks them up, and plays a celebratory **"Congratulations! You have reached your destination."** voice note and message on arrival.

## Deploying to GitHub Pages

This repository is pre-configured for **GitHub Pages** with relative asset paths (`base: './'`), pre-built static output in `docs/`, `.nojekyll`, `404.html`, and an automatic GitHub Actions workflow (`.github/workflows/deploy.yml`).

1. Sync or push this repository to GitHub (`main` or `master` branch) so the latest `src/`, `docs/`, and `.github/workflows/deploy.yml` changes are uploaded.
2. In your GitHub repository, go to **Settings → Secrets and variables → Actions** and add a repository secret named `VITE_GOOGLE_MAPS_API_KEY` (with your restricted Google Maps API key) so live Google Maps tiles, small markings, and routes load on your GitHub Pages site.
3. Go to **Settings → Pages** and set **Source** to **GitHub Actions** (or **Deploy from a branch → main → /docs**).
4. In **Firebase Console → Authentication → Settings → Authorized domains**, add `<username>.github.io` so Google Sign-In works on your live GitHub Pages URL.

## Local Development

```bash
npm install
npm run dev
```

## Production Static Build

```bash
npm run build
```
