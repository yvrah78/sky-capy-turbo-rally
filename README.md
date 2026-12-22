# SKY CAPY: TURBO RALLY

A joyful, high-craft 3D online multiplayer sky-archipelago hover-kart action racer inspired by **Star Fox** (barrel rolls, twin plasma blasters, golden boost rings, high-speed canyon flight) and **Mario Kart** (blue-to-gold drift sparks, boost pads, mystery item crates, homing projectiles, and party chaos).

Built with **Three.js**, **TypeScript**, **Vite**, and a single zero-database **Node.js + WebSocket (`ws`)** server — zero external images, zero external audio, zero paid APIs, and zero secrets required.

## Highlights

- **4 Original Animal Hover-Kart Pilots:**
  - **Capy** (Capybara) — sunny coral/orange glider, chill pilot goggles, animated flapping scarf
  - **Axol** (Axolotl) — neon teal/pink skimmer, pulsing glowing gill fins
  - **Tuco** (Toucan) — tropical gold/emerald jet, oversized colorful beak crest
  - **Shiba** (Shiba Inu) — royal sky-blue/white dart, bouncy ears & rally bandana
- **Stylized 3D Floating Sky-Archipelago:**
  - Closed 3-lap `CatmullRomCurve3` sky-circuit with soft elastic boundary rails
  - Custom GLSL sunset/twilight sky dome & shimmering canyon water shader
  - Procedural `CanvasTexture` surfaces (track deck, checkered start/finish arch, scrolling chevron boost pads, iridescent `?` mystery crates, fiesta piñata buoys, grassy islands with spinning windmills & floating crystal monoliths, puffy drifting clouds)
  - Dynamic FOV punch, banking/leaning, dual wingtip contrails, blue -> gold drift sparks, barrel-roll deflect shield ring, confetti bursts, and subtle camera shake
- **4 Working Arcade Items:**
  1. **Comet Coconut** — homing projectile targeting the racer ahead (with incoming lock-on alert; deflectable by **Barrel Roll**!)
  2. **Turbo Pepper** — fiery speed surge + FOV punch + jam immunity
  3. **Bubble Shield** — radial shockwave knocking back nearby rivals + restores shield pips
  4. **Sticky Jam Cloud** — berry-purple hazard dropped behind your kart
- **Real Online Multiplayer + Instant Solo vs AI Bots:**
  - One-click **Quick Play (Solo vs Bots)**, **Create Online Room**, or **Join by 6-Char Code**
  - Shareable invite links (`/?room=CODE`) prefill the room code automatically
  - Up to **8 human players** per room; AI Bot pilots automatically fill remaining slots up to **6 racers**
  - Authoritative 20 Hz server simulation with smooth 60 FPS client interpolation, live roster & Ready toggles, host reassignment on disconnect, and post-race **Podium & Stats** with **Rematch**
  - Friendly **Connecting / Reconnecting** indicator for free-tier cold starts
- **Procedural Web Audio API Synth:**
  - Upbeat arcade synth soundtrack + distinct SFX (blasters, barrel roll whoosh, ascending ring-combo chimes, drift hiss, crate roulette, lock-on chirp, shockwave boom, bonk stun, countdown `3-2-1-GO`, finish fanfare) with mute toggle
- **Bilingual EN / ES UI** and responsive desktop + mobile touch controls (`390×844` and up).

## Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Steer & Altitude (Climb / Dive) | `WASD` or `Arrow Keys` | Left Virtual Joystick |
| Twin Plasma Blasters | `Space` or Left Click | **FIRE** button |
| Barrel Roll (Deflects Shells + Boost) | `Q` / `E` or double-tap Left/Right | **ROLL** button |
| Drift (Blue -> Gold Sparks) / Overdrive | Hold `Shift` | **DRIFT** button |
| Use Active Item | `F` / `Enter` / Right Click | **ITEM** button |

## Security by Default

- **CSPRNG IDs & Room Codes:** `node:crypto.randomBytes` (exact 32-character unambiguous alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` with zero modulo bias) and `node:crypto.randomUUID()`.
- **Strict WebSocket Validation:** `maxPayload: 4096`, strict JSON parse with prototype-pollution guard, allowlisted message types, finite numeric clamping, sanitized display names (`<= 16` chars), per-socket token-bucket rate limiter, max active room cap, and `Origin` verification (same-origin, localhost dev, plus optional `ALLOWED_ORIGINS` env var).
- **Safe DOM Rendering:** All dynamic player names, codes, and labels render via safe DOM text nodes (`textContent`) — zero `innerHTML` sinks.
- **HTTP Hardening:** Strict path-traversal & dotfile blocking on `dist/`, plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Frame-Options: DENY`, and a CSP without `unsafe-eval`.

## Local Setup & Preview

Requires **Node.js 22+**.

```bash
# Install dependencies
npm ci

# Production build (client dist/ + server dist-server/)
npm run build

# Run the single-service production server on http://localhost:3000
npm start
```

Open `http://localhost:3000` in one browser window to host a room, then click **Copy Invite Link** and open `http://localhost:3000/?room=CODE` in a second window or incognito tab to test live 2-player online play.

### Development Hot Reload

Run the WebSocket/API server and Vite dev server in two terminals:

```bash
# Terminal 1 (WS + /healthz on :3000)
npm run dev

# Terminal 2 (Vite HMR client on :5173, proxying /ws and /healthz to :3000)
npm run dev:client
```

### Checks, Tests & Playwright Verification

```bash
npm run typecheck          # Strict TypeScript check (client + shared + server)
npm test                   # Vitest unit & integration suite
npm audit --audit-level=high
npm run build              # Build dist/ and dist-server/
npm start                  # Start server on :3000
npm run verify:e2e         # Headless Playwright verification & screenshot capture into artifacts/
```

## Single-Service Deployment ($0 Free Tier Ready)

The built server binds to `0.0.0.0:$PORT` (default `3000`), serves static assets from `dist/`, accepts WebSocket connections on `/ws`, exposes `GET /healthz` returning `200 {"ok":true}`, and handles `SIGTERM` gracefully.

### Option A: Render Free Tier (Recommended, $0)

This repository includes a ready-to-use [`render.yaml`](./render.yaml) Blueprint:

1. Push this repository to GitHub (or GitLab/Bitbucket).
2. In the Render Dashboard, choose **New -> Blueprint** (or **New -> Web Service**) and connect the repo.
3. Verify the settings (auto-populated from `render.yaml`):
   - **Runtime:** Node (`NODE_VERSION=22`)
   - **Plan:** Free (`$0/mo`)
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/healthz`
4. *(Optional)* If you attach a custom domain or reverse proxy in front of Render, set `ALLOWED_ORIGINS` to a comma-separated list of allowed origins (e.g. `https://play.yourdomain.com`). Same-origin works automatically without setting it.

> Note: Render Free web services spin down after 15 minutes of inactivity and wake up automatically on the first request (~30–60s). The client displays a friendly connecting banner while the server wakes up.

### Option B: Railway or Any Node 22 Host

```bash
npm ci && npm run build && npm start
```

Configure:
- **Port:** Automatically reads `process.env.PORT` (binds `0.0.0.0:$PORT`)
- **Health check:** `GET /healthz` -> `200 {"ok":true}`
- **Environment variables:** None required (`NODE_ENV=production` recommended; `ALLOWED_ORIGINS` optional for custom cross-origin frontends).
