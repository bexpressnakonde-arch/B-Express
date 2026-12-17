# B-Express Nakonde

Nakonde-only ride-hailing, goods transport, and local promotion platform connecting passengers, verified motorbike/car/ride-truck drivers, promo creators, and dispatch admins across Nakonde Town and the Zambia–Tanzania border.

## Key Features

- **Classic Nakonde Street Map (Zero API Keys Required)**: Built-in interactive street map covering Nakonde Town, Katozi, Ntindi, Wulondo Checkpoint, ZRA Border, TAZARA, and surrounding areas with optional Current Location pinning and spoken turn-by-turn voice directions.
- **Three Vehicle Categories**: Book **Motorbikes**, **Taxi Cars**, or **Ride Trucks** (Pickup, Canter, Heavy Cargo) with live fare calculation and nearest-driver dispatch.
- **Promotion & Local Adverts**: Automated rotating local adverts on the Home Page with photo/short-video support, **Former Price (Was)**, **New Price (Now)**, and automatic **`% FREE`** calculation.
- **Unlimited Instant-Approval Promo Codes**: Creators can submit promo codes with instant appearance in the Admin approval queue, plus Admin direct promo code creation, renaming, payout tracking, and deletion.
- **Top Admin & Sub-Admin Controls**: Full management of driver subscriptions, dual-face completed ride records with end-point inspection, security alerts, and confirmed deletions.

## Zero-Config GitHub Pages Deployment

This repository is 100% static-host compatible and pre-configured for **GitHub Pages** (including custom domain `bexpressnakonde.com` via `CNAME`) with **no repository secrets or backend server required**:

- Relative asset paths (`base: './'`)
- Automatic clean builds mirrored into `docs/` (including `index.html`, `404.html`, `.nojekyll`, `CNAME`, and `assets/`)
- Automatic GitHub Actions deployment workflow (`.github/workflows/deploy.yml`) on every push to `main` or `master`

Just push to GitHub—GitHub Pages automatically publishes the latest build via **GitHub Actions** or **Branch `/docs`**. Ensure your live domain (`bexpressnakonde.com` or `<username>.github.io`) is listed under **Firebase Console → Authentication → Settings → Authorized domains** for Google Sign-In.

## Local Development

```bash
npm install
npm run dev
```

## Production Static Build

```bash
npm run build
```
