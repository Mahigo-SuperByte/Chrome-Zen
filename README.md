<img width="190" height="190" alt="Google_Chrome_icon_(February_2022)" src="https://github.com/user-attachments/assets/20f5b349-437f-4360-a47a-1645ff3baca1" />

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
