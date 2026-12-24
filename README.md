<svg version="1.2" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="190" height="190">
	<defs>
		<linearGradient id="g1" x2="1" gradientUnits="userSpaceOnUse" gradientTransform="matrix(41.564,0,0,30,3.217,15)">
			<stop offset="0" stop-color="#b49fd8"/>
			<stop offset="1" stop-color="#b49fd8"/>
		</linearGradient>
		<linearGradient id="g2" x2="1" gradientUnits="userSpaceOnUse" gradientTransform="matrix(20.782,-35.995,25.981,15,20.722,47.679)">
			<stop offset="0" stop-color="#7a56b8"/>
			<stop offset="1" stop-color="#7a56b8"/>
		</linearGradient>
		<linearGradient id="g3" x2="1" gradientUnits="userSpaceOnUse" gradientTransform="matrix(-20.782,-35.995,25.981,-15,26.598,46.502)">
			<stop offset="0" stop-color="#5b2d9e"/>
			<stop offset="1" stop-color="#5b2d9e"/>
		</linearGradient>
	</defs>
	<style>
		.s0 { fill: #ffffff } 
		.s1 { fill: none } 
		.s2 { fill: url(#g1) } 
		.s3 { fill: #4a237a } 
		.s4 { fill: url(#g2) } 
		.s5 { fill: url(#g3) } 
	</style>
	<g id="Layer 1">
		<path class="s0" d="m24 35.99c-6.64 0-12-5.36-12-12 0-6.63 5.36-12 12-12 6.64 0 12 5.37 12 12 0 6.64-5.36 12-12 12z"/>
		<path class="s1" d="m3.22 36c4.85 8.41 14.29 13.06 23.91 11.79 9.63-1.26 17.54-8.2 20.05-17.58 2.51-9.37-0.87-19.34-8.57-25.25-7.7-5.91-18.2-6.6-26.61-1.74-2.73 1.57-5.12 3.67-7.04 6.17-1.92 2.5-3.33 5.35-4.14 8.4-0.82 3.04-1.03 6.22-0.61 9.34 0.41 3.13 1.43 6.14 3.01 8.87zm31.17-18c2.43 4.2 2.08 9.45-0.87 13.31-2.95 3.85-7.94 5.54-12.63 4.28-4.68-1.26-8.15-5.21-8.79-10.02-0.63-4.82 1.7-9.54 5.9-11.96 1.36-0.79 2.87-1.3 4.43-1.51 1.57-0.2 3.15-0.1 4.68 0.31 1.52 0.41 2.94 1.11 4.2 2.07 1.25 0.96 2.29 2.16 3.08 3.52z"/>
		<path class="s2" d="m24 12h20.78c-2.1-3.65-5.13-6.68-8.78-8.78-3.65-2.11-7.79-3.22-12-3.22-4.21 0-8.35 1.11-12 3.22-3.65 2.1-6.68 5.13-8.78 8.78l10.39 18h0.01c-1.06-1.83-1.62-3.89-1.62-6 0-2.11 0.55-4.18 1.6-6 1.06-1.83 2.57-3.34 4.4-4.4 1.82-1.05 3.89-1.6 6-1.6z"/>
		<path class="s3" d="m24 33.5c-5.25 0-9.5-4.25-9.5-9.5 0-5.25 4.25-9.5 9.5-9.5 5.25 0 9.5 4.25 9.5 9.5 0 5.25-4.25 9.5-9.5 9.5z"/>
		<path class="s4" d="m34.39 30l-10.39 18c4.21 0 8.35-1.11 12-3.21 3.65-2.11 6.68-5.14 8.78-8.79 2.11-3.65 3.22-7.79 3.22-12 0-4.21-1.11-8.35-3.22-12h-20.78v0.01c2.1 0 4.17 0.55 6 1.6 1.83 1.05 3.34 2.57 4.4 4.39 1.05 1.83 1.61 3.9 1.6 6 0 2.11-0.55 4.18-1.61 6z"/>
		<path class="s5" d="m13.61 30l-10.39-17.99c-2.11 3.64-3.22 7.78-3.22 12 0 4.21 1.11 8.35 3.22 11.99 2.1 3.65 5.13 6.68 8.78 8.79 3.65 2.1 7.79 3.21 12 3.21l10.39-18c-1.05 1.82-2.57 3.34-4.39 4.4-1.82 1.05-3.89 1.61-6 1.61-2.11 0-4.18-0.56-6-1.61-1.83-1.05-3.34-2.57-4.39-4.4z"/>
	</g>
</svg><img width="190" height="190" alt="Google_Chrome_icon_(February_2022) (2)" src="https://github.com/user-attachments/assets/443e6645-481f-4f3e-b2d2-7c3d8eec2aeb" />
# Chrome Zen

A mindfulness-focused, anti-doomscroll browser edition designed to reduce digital fatigue and promote calm, intentional web browsing.

## Features

- **Three Iframe-Free Browsing Modes**
  - **Site Mirror**: `wget`-style website capture that archives HTML, CSS, stylesheets, fonts, images, and JavaScript sources into downloadable `.zip` bundles and renders pages cleanly via Shadow DOM isolation—plus `.zip` archive import and source inspection.
  - **Puppeteer Live VM**: Launches a real interactive headless Chromium session streamed over WebSocket for JavaScript-heavy web apps, forms, media, right-click/double-click, and keyboard input:
    - **Live VM Audio**: Captures Web Audio API output, HTML5 `<video>`/`<audio>` streams, cross-origin `ffmpeg` sidecar audio, and PulseAudio monitor streams (`chromium` + `pulseaudio` in Docker) into the host browser.
    - **Bidirectional OS File Transfers**: Downloads triggered inside the Live VM stream straight to your computer's browser, and clicking an Import/Upload button or file input (`<input type="file">` / `showOpenFilePicker`) opens your system file manager to upload files back into the VM page.
  - **Sunset Reader View**: distraction-free reading mode that strips scripts, overlays, and ads into calm paginated typography with reading-time estimates.
- **Mindful Tab Sanctuary & Calm Tools**: Soft tab cap (up to 5 active tabs with automatic quiet archiving), breathing pause prompts, and ambient soundscapes.
- **Privacy-First Open Web Search**: Aggregates public search results via `/api/search` with an optional balanced summary via Gemini search grounding (`/api/search/overview`).

## Tech Stack

- **Frontend**: React 19, Vite, Tailwind CSS, Lucide Icons
- **Backend**: Express, WebSocket (`ws`), `tsx`, JSZip, `puppeteer-core`, `@google/genai`
- **Container & Hosting**: Docker (`node:22-slim` with `chromium`, `ffmpeg`, `pulseaudio`), Render (`render.yaml`)

## Getting Started

### Prerequisites

- Node.js 22+
- Chromium / `chrome-headless-shell` installed locally (or set `PUPPETEER_EXECUTABLE_PATH`)

### Environment Variables

Copy `.env.example` to `.env` and configure any optional values:

| Variable | Description |
| --- | --- |
| `GEMINI_API_KEY` | Optional API key for Gemini Search overview (`/api/search/overview`) |
| `APP_URL` | Hosted application URL |
| `PUPPETEER_EXECUTABLE_PATH` | Optional path to Chromium binary for Live VM mode |
| `PORT` | Server port (defaults to `3000`) |

### Local Development

```bash
npm install
npm run dev
```

The app and WebSocket server start together on `http://localhost:3000`.

### Scripts

- `npm run dev` — Start Express + Vite development server on port `3000`
- `npm run build` — Build frontend bundle into `dist/`
- `npm start` — Run production server (`NODE_ENV=production tsx server.ts`)
- `npm run lint` — Type-check codebase (`tsc --noEmit`)
- `npx tsx --test src/utils/browserLogic.test.ts` — Run pure logic and security helper unit tests

## Deploying with Docker / Render

This repository includes a production `Dockerfile` and `render.yaml` preconfigured with Chromium, `ffmpeg`, PulseAudio, and health checks on `/api/health`.

```bash
docker build -t chrome-zen .
docker run -p 3000:3000 -e GEMINI_API_KEY=your_key chrome-zen
```

## API Overview

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Server health and Live VM capability status |
| `GET /api/search?q=...` | Public web search results |
| `GET /api/render?url=...` | Safe distraction-free article extraction |
| `POST /api/mirror` | Capture a public website into a downloadable `.zip` mirror |
| `POST /api/mirror/import` | Import a website `.zip` archive for offline browsing |
| `GET /api/mirror/:id/download` | Download stored website mirror `.zip` |
| `POST /api/vm/session` | Launch an interactive Puppeteer Live VM session |
| `WS /api/vm/ws?sessionId=...` | Real-time screencast frames, input, PCM audio, and file transfer events |
| `GET /api/vm/session/:id/download/:guid` | Stream a file downloaded inside the Live VM to your browser |
| `POST /api/vm/session/:id/upload/:requestId` | Upload system-picked file(s) to an active Live VM file chooser |

## Project Structure

- `server.ts` — Express API server, Vite middleware / static serving, and HTTP/WebSocket entry point
- `src/App.tsx` — Root browser shell
- `src/components/` — Tab strip, toolbar, Site Mirror Shadow DOM renderer, Puppeteer Live VM canvas, and built-in views
- `src/server/mirrorEngine.ts` — Recursive website mirroring and `.zip` archive bundling
- `src/server/puppeteerVm.ts` — Puppeteer Live VM lifecycle, CDP screencast, 3-tier audio capture, and file transfer bridges
- `src/utils/browserLogic.ts` — URL/input classification, sanitization, PCM codec, and pure helpers
