import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Server } from 'node:http';
import puppeteer, {
  type Browser,
  type CDPSession,
  type FileChooser,
  type KeyInput,
  type Page,
} from 'puppeteer-core';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  encodeVmPcmPacket,
  hasNonSilentPcm16,
  isSafeExternalUrl,
  isValidMirrorId,
  isValidVmTransferId,
  sanitizeTransferFilename,
} from '../utils/browserLogic.ts';

export type PublicUrlAsserter = (rawUrl: string) => Promise<URL>;

const VM_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PCM_TARGET_RATE = 24000;
const PCM_FRAME_BYTES = 1920; // 40ms @ 24kHz mono Int16
const MAX_VM_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_VM_UPLOAD_FILES = 10;
const MAX_VM_DOWNLOAD_BYTES = 100 * 1024 * 1024;

interface VmClientMessage {
  type:
    | 'init'
    | 'navigate'
    | 'back'
    | 'forward'
    | 'reload'
    | 'stop'
    | 'resize'
    | 'mouse'
    | 'key'
    | 'paste'
    | 'media'
    | 'fileChooserCancel'
    | 'ping';
  url?: string;
  requestId?: string;
  width?: number;
  height?: number;
  action?: 'move' | 'down' | 'up' | 'click' | 'dblclick' | 'wheel' | 'togglePlay' | 'setVolume' | 'setMuted';
  x?: number;
  y?: number;
  button?: 'left' | 'middle' | 'right';
  clickCount?: number;
  deltaX?: number;
  deltaY?: number;
  key?: string;
  code?: string;
  text?: string;
  keyType?: 'keyDown' | 'keyUp' | 'char';
  modifiers?: number;
  keyCode?: number;
  volume?: number;
  muted?: boolean;
}

interface SidecarState {
  proc: ChildProcess;
  src: string;
  startedAt: number;
  startPos: number;
  gen: number;
}

interface VmDownloadEntry {
  guid: string;
  filename: string;
  filePath: string;
  bytes: number;
  ready: boolean;
  createdAt: number;
}

interface VmFileChooserEntry {
  requestId: string;
  chooser: FileChooser;
  multiple: boolean;
  stagedPaths: string[];
  createdAt: number;
}

interface VmSession {
  id: string;
  browser: Browser;
  page: Page;
  cdp: CDPSession;
  browserCdp: CDPSession;
  ws: WebSocket | null;
  url: string;
  title: string;
  width: number;
  height: number;
  lastActive: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
  screencastActive: boolean;
  audioEnabled: boolean;
  volume: number;
  closed: boolean;
  // Session-confined temp directories for bidirectional file transfers
  vmRootDir: string;
  downloadDir: string;
  uploadDir: string;
  downloads: Map<string, VmDownloadEntry>;
  pendingFileChoosers: Map<string, VmFileChooserEntry>;
  // OS-level PulseAudio monitor (used with full Chromium in Render Docker)
  pulseSinkName: string | null;
  pulseModuleId: string | null;
  parecProc: ChildProcess | null;
  // Sidecar ffmpeg stream for cross-origin CORS-blocked HTTP(S) media
  sidecar: SidecarState | null;
  sidecarGen: number;
  lastAudioPacketAt: number;
}

const MAX_VM_SESSIONS = 3;
const IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const sessions = new Map<string, VmSession>();

interface ChromiumCandidate {
  path: string;
  isHeadlessShell: boolean;
}

let cachedCandidates: ChromiumCandidate[] | null = null;

/**
 * Strictly verifies that a path points to a real executable regular file
 * (never a directory like "/", empty string, or non-executable file).
 */
export function isExecutableFile(rawPath: string | undefined): string | null {
  if (!rawPath) return null;
  const cleaned = rawPath.trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned || cleaned === '/' || cleaned.endsWith('/')) return null;
  const resolved = path.resolve(cleaned);
  if (resolved === path.parse(resolved).root) return null;
  try {
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) return null;
    fs.accessSync(resolved, fs.constants.X_OK);
    return resolved;
  } catch {
    return null;
  }
}

function findExecutableInPaths(candidates: string[]): string | null {
  for (const p of candidates) {
    const valid = isExecutableFile(p);
    if (valid) return valid;
  }
  return null;
}

function findFilesRecursive(dir: string, targets: Set<string>, maxDepth = 5): string[] {
  if (maxDepth < 0) return [];
  const found: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && targets.has(entry.name)) {
      const valid = isExecutableFile(full);
      if (valid) found.push(valid);
    }
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      found.push(...findFilesRecursive(path.join(dir, entry.name), targets, maxDepth - 1));
    }
  }
  return found;
}

export function resolveChromiumExecutables(): ChromiumCandidate[] {
  if (cachedCandidates && cachedCandidates.length > 0) return cachedCandidates;

  const seen = new Set<string>();
  const candidates: ChromiumCandidate[] = [];
  const pushIfValid = (rawPath: string | undefined, forceShell?: boolean) => {
    const valid = isExecutableFile(rawPath);
    if (!valid || seen.has(valid)) return;
    seen.add(valid);
    candidates.push({
      path: valid,
      isHeadlessShell:
        typeof forceShell === 'boolean'
          ? forceShell
          : path.basename(valid).toLowerCase().includes('headless-shell'),
    });
  };

  // 1. Explicit env overrides (strictly validated so "/" or empty/bad values are skipped)
  pushIfValid(process.env.PUPPETEER_EXECUTABLE_PATH);
  pushIfValid(process.env.CHROME_PATH);

  // 2. Standard system Chromium/Chrome installs (Render Docker / Linux)
  for (const sysPath of [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ]) {
    pushIfValid(sysPath, false);
  }

  // 3. Playwright / Puppeteer downloaded browser caches
  const searchRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    '/ms-playwright',
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'puppeteer'),
  ].filter((v): v is string => Boolean(v && v.trim()));

  for (const root of searchRoots) {
    for (const fullChrome of findFilesRecursive(root, new Set(['chrome', 'chromium']), 5)) {
      pushIfValid(fullChrome, false);
    }
  }
  for (const root of searchRoots) {
    for (const shellChrome of findFilesRecursive(root, new Set(['chrome-headless-shell']), 5)) {
      pushIfValid(shellChrome, true);
    }
  }

  cachedCandidates = candidates;
  return candidates;
}

export function resolveChromiumExecutable(): ChromiumCandidate | null {
  return resolveChromiumExecutables()[0] ?? null;
}

function getPulseBinaries() {
  const pactl = findExecutableInPaths(['/usr/bin/pactl', '/usr/local/bin/pactl', '/bin/pactl']);
  const parec = findExecutableInPaths(['/usr/bin/parec', '/usr/local/bin/parec', '/bin/parec']);
  const pulseaudio = findExecutableInPaths(['/usr/bin/pulseaudio', '/usr/local/bin/pulseaudio', '/bin/pulseaudio']);
  return { pactl, parec, pulseaudio };
}

function getFfmpegBinary(): string | null {
  return findExecutableInPaths(['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/bin/ffmpeg']);
}

export function getVmCapabilities() {
  const exec = resolveChromiumExecutable();
  const pulse = getPulseBinaries();
  const ffmpeg = getFfmpegBinary();
  const osAudio = Boolean(pulse.pactl && pulse.parec && exec && !exec.isHeadlessShell);
  return {
    available: Boolean(exec),
    executable: exec ? path.basename(exec.path) : null,
    mode: exec ? (exec.isHeadlessShell ? 'headless-shell' : 'chromium') : 'unavailable',
    audioBackends: {
      pulseaudio: osAudio,
      webaudio: Boolean(exec),
      ffmpegSidecar: Boolean(ffmpeg),
    },
    activeSessions: sessions.size,
    maxSessions: MAX_VM_SESSIONS,
  };
}

function sendJson(ws: WebSocket | null, payload: Record<string, unknown>) {
  if (!ws || ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // ignore closed socket race
  }
}

function sendBinaryPcm(session: VmSession, pcmBytes: Uint8Array, sampleRate: number) {
  if (!session.audioEnabled || !session.ws || session.ws.readyState !== 1) return;
  if (!hasNonSilentPcm16(pcmBytes, 8)) return;
  session.lastAudioPacketAt = Date.now();
  try {
    const packet = encodeVmPcmPacket(pcmBytes, sampleRate);
    session.ws.send(packet, { binary: true });
  } catch {
    // ignore closed socket race
  }
}

function clampDim(val: unknown, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
  return Math.max(360, Math.min(1600, n));
}

function resetIdleTimer(session: VmSession) {
  session.lastActive = Date.now();
  if (session.idleTimer) clearTimeout(session.idleTimer);
  session.idleTimer = setTimeout(() => {
    void destroyVmSession(session.id);
  }, IDLE_TIMEOUT_MS);
}

function killChildProcess(proc: ChildProcess | null | undefined) {
  if (!proc) return;
  try {
    if (!proc.killed) {
      proc.kill('SIGTERM');
      const timer = setTimeout(() => {
        try {
          if (!proc.killed) proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, 300);
      timer.unref?.();
    }
  } catch {
    // ignore
  }
}

function stopFfmpegSidecar(session: VmSession, invalidatePending = true) {
  if (invalidatePending) {
    session.sidecarGen += 1;
  }
  if (session.sidecar) {
    killChildProcess(session.sidecar.proc);
    session.sidecar = null;
  }
}

function createPulseSink(sessionShortId: string): { sinkName: string; moduleId: string } | null {
  const { pactl, parec, pulseaudio } = getPulseBinaries();
  if (!pactl || !parec) return null;

  try {
    try {
      execFileSync(pactl, ['info'], { stdio: 'ignore', timeout: 2000 });
    } catch {
      if (pulseaudio) {
        execFileSync(pulseaudio, ['--start', '--exit-idle-time=-1', '--disallow-exit'], {
          stdio: 'ignore',
          timeout: 3000,
        });
      }
      execFileSync(pactl, ['info'], { stdio: 'ignore', timeout: 2000 });
    }

    const safeSuffix = sessionShortId.replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'vm';
    const sinkName = `zen_vm_${safeSuffix}`;
    const out = execFileSync(
      pactl,
      ['load-module', 'module-null-sink', `sink_name=${sinkName}`, `sink_properties=device.description=${sinkName}`],
      { encoding: 'utf8', timeout: 2000 }
    ).trim();
    const moduleId = /^\d+$/.test(out) ? out : '';
    return { sinkName, moduleId };
  } catch {
    return null;
  }
}

function attachPcmStreamReader(proc: ChildProcess, onFrame: (frame: Uint8Array) => void) {
  let pendingByte: number | null = null;
  let chunkParts: Buffer[] = [];
  let totalBytes = 0;

  proc.stdout?.on('data', (rawChunk: Buffer) => {
    let chunk = rawChunk;
    if (pendingByte !== null) {
      chunk = Buffer.concat([Buffer.from([pendingByte]), rawChunk]);
      pendingByte = null;
    }
    if (chunk.length % 2 === 1) {
      pendingByte = chunk[chunk.length - 1];
      chunk = chunk.subarray(0, chunk.length - 1);
    }
    if (chunk.length === 0) return;

    chunkParts.push(chunk);
    totalBytes += chunk.length;

    while (totalBytes >= PCM_FRAME_BYTES) {
      const merged = chunkParts.length === 1 ? chunkParts[0] : Buffer.concat(chunkParts, totalBytes);
      const frame = merged.subarray(0, PCM_FRAME_BYTES);
      onFrame(frame);
      const rest = merged.subarray(PCM_FRAME_BYTES);
      chunkParts = rest.length > 0 ? [rest] : [];
      totalBytes = rest.length;
    }
  });
}

function startPulseCapture(session: VmSession) {
  if (!session.pulseSinkName || session.closed) return;
  const { parec } = getPulseBinaries();
  if (!parec) return;

  const proc = spawn(
    parec,
    [
      `--device=${session.pulseSinkName}.monitor`,
      '--format=s16le',
      `--rate=${PCM_TARGET_RATE}`,
      '--channels=1',
      '--latency-msec=40',
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] }
  );
  session.parecProc = proc;

  attachPcmStreamReader(proc, (frame) => {
    if (session.closed) return;
    sendBinaryPcm(session, frame, PCM_TARGET_RATE);
  });

  proc.on('exit', () => {
    if (session.parecProc === proc) {
      session.parecProc = null;
    }
  });
}

async function resolveSafePublicMediaUrl(
  rawUrl: string,
  assertPublicDestination: PublicUrlAsserter,
  maxRedirects = 3
): Promise<URL> {
  let current = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await assertPublicDestination(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const resp = await fetch(safeUrl.toString(), {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': VM_USER_AGENT },
      });
      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location) break;
        current = new URL(location, safeUrl.toString()).toString();
        continue;
      }
      return safeUrl;
    } catch {
      return safeUrl;
    } finally {
      clearTimeout(timer);
    }
  }
  return assertPublicDestination(current);
}

async function syncFfmpegSidecar(
  session: VmSession,
  payload: { active?: boolean; playing?: boolean; src?: string; currentTime?: number; muted?: boolean },
  assertPublicDestination: PublicUrlAsserter
) {
  if (session.closed || session.pulseSinkName) return;
  const ffmpeg = getFfmpegBinary();
  if (!ffmpeg) return;

  const src = typeof payload.src === 'string' ? payload.src.trim() : '';
  const shouldPlay = Boolean(payload.active && payload.playing && src);
  if (!shouldPlay || (!src.startsWith('http://') && !src.startsWith('https://'))) {
    stopFfmpegSidecar(session);
    return;
  }

  const pos = typeof payload.currentTime === 'number' && Number.isFinite(payload.currentTime)
    ? Math.max(0, Math.min(43200, payload.currentTime))
    : 0;

  if (session.sidecar && session.sidecar.src === src) {
    const elapsed = (Date.now() - session.sidecar.startedAt) / 1000;
    const expectedPos = session.sidecar.startPos + elapsed;
    if (Math.abs(pos - expectedPos) < 2.8) {
      return; // Sidecar is already in sync with VM playback
    }
  }

  const gen = ++session.sidecarGen;
  if (session.sidecar) {
    killChildProcess(session.sidecar.proc);
    session.sidecar = null;
  }

  let safeMediaUrl: URL;
  try {
    safeMediaUrl = await resolveSafePublicMediaUrl(src, assertPublicDestination);
  } catch {
    return;
  }

  if (session.closed || session.sidecarGen !== gen) return;

  const args = [
    '-nostdin',
    '-loglevel',
    'error',
    '-protocol_whitelist',
    'http,https,tcp,tls,crypto',
    '-user_agent',
    VM_USER_AGENT,
    ...(pos > 0.25 ? ['-ss', pos.toFixed(2)] : []),
    '-re',
    '-i',
    safeMediaUrl.toString(),
    '-vn',
    '-ac',
    '1',
    '-ar',
    String(PCM_TARGET_RATE),
    '-f',
    's16le',
    'pipe:1',
  ];

  const proc = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'ignore'] });
  session.sidecar = {
    proc,
    src,
    startedAt: Date.now(),
    startPos: pos,
    gen,
  };

  sendJson(session.ws, {
    type: 'media',
    hasMedia: true,
    playing: true,
    muted: Boolean(payload.muted || !session.audioEnabled),
    volume: session.volume,
    audioMode: 'sidecar',
  });

  attachPcmStreamReader(proc, (frame) => {
    if (session.closed || session.sidecarGen !== gen) return;
    sendBinaryPcm(session, frame, PCM_TARGET_RATE);
  });

  proc.on('exit', () => {
    if (session.sidecar?.proc === proc) {
      session.sidecar = null;
    }
  });
}

export async function destroyVmSession(sessionId: string): Promise<boolean> {
  const session = sessions.get(sessionId);
  if (!session) return false;
  sessions.delete(sessionId);
  session.closed = true;
  if (session.idleTimer) {
    clearTimeout(session.idleTimer);
    session.idleTimer = null;
  }
  stopFfmpegSidecar(session);
  killChildProcess(session.parecProc);
  session.parecProc = null;

  if (session.pulseModuleId) {
    const { pactl } = getPulseBinaries();
    if (pactl) {
      try {
        execFileSync(pactl, ['unload-module', session.pulseModuleId], { stdio: 'ignore', timeout: 1500 });
      } catch {
        // ignore
      }
    }
    session.pulseModuleId = null;
    session.pulseSinkName = null;
  }

  for (const entry of session.pendingFileChoosers.values()) {
    try {
      await entry.chooser.cancel().catch(() => {});
    } catch {
      // ignore
    }
  }
  session.pendingFileChoosers.clear();
  session.downloads.clear();

  try {
    await session.cdp.send('Page.stopScreencast').catch(() => {});
  } catch {
    // ignore
  }
  try {
    await session.browserCdp.detach().catch(() => {});
  } catch {
    // ignore
  }
  try {
    session.ws?.close(1000, 'Session closed');
  } catch {
    // ignore
  }
  try {
    await session.browser.close();
  } catch {
    // ignore
  }
  try {
    fs.rmSync(session.vmRootDir, { recursive: true, force: true });
  } catch {
    // ignore temp cleanup failure
  }
  return true;
}

export async function shutdownAllVmSessions(): Promise<void> {
  const ids = Array.from(sessions.keys());
  await Promise.allSettled(ids.map((id) => destroyVmSession(id)));
}

/**
 * Injected into EVERY document (main frame + iframes) inside Puppeteer VM:
 *  - Tracks <video>, <audio>, and off-DOM `new Audio()` playback state
 *  - Intercepts Web Audio API `AudioNode.prototype.connect` so synths, UI clicks, and games emit sound
 *  - Captures same-origin/CORS <video>/<audio> directly via Web Audio
 *  - Reports cross-origin CORS-tainted HTTP(S) media without silencing it so ffmpeg sidecar captures audio
 *  - Forwards child-frame audio & status safely to top frame via postMessage
 */
const VM_MEDIA_BRIDGE_SCRIPT = `
(() => {
  if (window.__zenMediaBridgeInstalled) return;
  window.__zenMediaBridgeInstalled = true;

  const isTop = window === window.top;
  const USE_OS_CAPTURE = Boolean(window.__zenUseOsAudioCapture);
  const customAudioEls = new Set();
  const capturedEls = new WeakSet();
  const corsTaintedEls = new WeakSet();
  const contextTaps = new WeakMap();
  let mediaCaptureCtx = null;
  let lastStatusKey = '';
  let lastCorsKey = '';
  let lastWebAudioAt = 0;
  let hadSentMedia = false;

  window.__zenVmMuted = Boolean(window.__zenVmMuted);
  window.__zenVmVolume = typeof window.__zenVmVolume === 'number' ? window.__zenVmVolume : 1;

  function emitStatus(status) {
    try {
      if (!isTop) {
        // Child iframes with no active media should not clear the parent document's media bar
        if (!status.hasMedia && !hadSentMedia) return;
        hadSentMedia = Boolean(status.hasMedia);
      }
      const key = JSON.stringify(status);
      if (key === lastStatusKey) return;
      lastStatusKey = key;
      if (isTop && typeof window.__zenMediaStatus === 'function') {
        window.__zenMediaStatus(status);
      } else if (!isTop && window.top) {
        window.top.postMessage({ __zenBridge: true, kind: 'mediaStatus', payload: status }, '*');
      }
    } catch {}
  }

  function emitCorsMedia(info) {
    try {
      const key = JSON.stringify({
        active: Boolean(info.active),
        playing: Boolean(info.playing),
        src: info.src || '',
        bucket: Math.floor((info.currentTime || 0) / 2),
        muted: Boolean(info.muted),
      });
      if (key === lastCorsKey && info.playing) return;
      lastCorsKey = key;
      if (isTop && typeof window.__zenCorsMedia === 'function') {
        window.__zenCorsMedia(info);
      } else if (!isTop && window.top) {
        window.top.postMessage({ __zenBridge: true, kind: 'corsMedia', payload: info }, '*');
      }
    } catch {}
  }

  function emitAudioFloat32(floatData, sampleRate) {
    if (USE_OS_CAPTURE || window.__zenVmMuted) return;
    let peak = 0;
    for (let i = 0; i < floatData.length; i++) {
      const a = Math.abs(floatData[i]);
      if (a > peak) peak = a;
    }
    if (peak < 0.0005) return false;

    const pcm = new Int16Array(floatData.length);
    for (let i = 0; i < floatData.length; i++) {
      const s = Math.max(-1, Math.min(1, floatData[i]));
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    let binary = '';
    const bytes = new Uint8Array(pcm.buffer);
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const b64 = btoa(binary);
    const rate = sampleRate || 24000;
    if (isTop && typeof window.__zenAudioChunk === 'function') {
      window.__zenAudioChunk(b64, rate);
    } else if (!isTop && window.top) {
      window.top.postMessage({ __zenBridge: true, kind: 'audioChunk', pcm: b64, sampleRate: rate }, '*');
    }
    return true;
  }

  // Receive forwarded events from child iframes in the top document
  if (isTop) {
    window.addEventListener('message', (ev) => {
      const d = ev.data;
      if (!d || d.__zenBridge !== true) return;
      if (d.kind === 'audioChunk' && typeof d.pcm === 'string' && typeof window.__zenAudioChunk === 'function') {
        window.__zenAudioChunk(d.pcm, Number(d.sampleRate) || 24000);
      } else if (d.kind === 'mediaStatus' && d.payload && typeof window.__zenMediaStatus === 'function') {
        window.__zenMediaStatus(d.payload);
      } else if (d.kind === 'corsMedia' && d.payload && typeof window.__zenCorsMedia === 'function') {
        window.__zenCorsMedia(d.payload);
      }
    });
  }

  // Intercept Web Audio API AudioNode.connect so synth/game/sound-effect AudioContexts emit live audio
  if (!USE_OS_CAPTURE && typeof window.AudioNode === 'function') {
    const origConnect = window.AudioNode.prototype.connect;
    const origDisconnect = window.AudioNode.prototype.disconnect;

    function getOrCreateContextTap(ctx) {
      if (!ctx || typeof ctx.createScriptProcessor !== 'function') return null;
      if (typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext) return null;
      if (contextTaps.has(ctx)) return contextTaps.get(ctx);

      const tapGain = ctx.createGain();
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      const muteGain = ctx.createGain();
      muteGain.gain.value = 0;

      tapGain.__zenInternal = true;
      processor.__zenInternal = true;
      muteGain.__zenInternal = true;

      processor.onaudioprocess = (ev) => {
        if (window.__zenVmMuted) return;
        const input = ev.inputBuffer.getChannelData(0);
        if (emitAudioFloat32(input, ctx.sampleRate || 24000)) {
          lastWebAudioAt = Date.now();
        }
      };

      origConnect.call(tapGain, processor);
      origConnect.call(processor, muteGain);
      origConnect.call(muteGain, ctx.destination);

      const tap = { tapGain, connectedNodes: new WeakMap() };
      contextTaps.set(ctx, tap);
      return tap;
    }

    window.AudioNode.prototype.connect = function (target, outputIndex, inputIndex) {
      const result = origConnect.apply(this, arguments);
      try {
        if (
          !this.__zenInternal &&
          target &&
          target.context &&
          target === target.context.destination
        ) {
          const tap = getOrCreateContextTap(target.context);
          if (tap) {
            const outIdx = typeof outputIndex === 'number' ? outputIndex : 0;
            let connectedOutputs = tap.connectedNodes.get(this);
            if (!connectedOutputs) {
              connectedOutputs = new Set();
              tap.connectedNodes.set(this, connectedOutputs);
            }
            if (!connectedOutputs.has(outIdx)) {
              connectedOutputs.add(outIdx);
              origConnect.call(this, tap.tapGain, outIdx);
            }
          }
        }
      } catch {}
      return result;
    };

    window.AudioNode.prototype.disconnect = function (target) {
      try {
        if (!this.__zenInternal && this.context && contextTaps.has(this.context)) {
          const tap = contextTaps.get(this.context);
          if (arguments.length === 0 || target === this.context.destination) {
            tap.connectedNodes.delete(this);
            try {
              origDisconnect.call(this, tap.tapGain);
            } catch {}
          }
        }
      } catch {}
      return origDisconnect.apply(this, arguments);
    };
  }

  // Track detached \`new Audio(...)\` players created dynamically by sites
  if (typeof window.Audio === 'function') {
    const OrigAudio = window.Audio;
    const WrappedAudio = function (...args) {
      const el = new OrigAudio(...args);
      customAudioEls.add(el);
      el.addEventListener('play', inspectMedia, true);
      el.addEventListener('pause', inspectMedia, true);
      el.addEventListener('ended', inspectMedia, true);
      return el;
    };
    WrappedAudio.prototype = OrigAudio.prototype;
    window.Audio = WrappedAudio;
  }

  function getAllMediaElements() {
    const domEls = Array.from(document.querySelectorAll('video, audio'));
    const all = new Set(domEls);
    for (const c of customAudioEls) {
      all.add(c);
    }
    return Array.from(all);
  }

  function canTapViaWebAudioWithoutBreaking(el) {
    if (corsTaintedEls.has(el)) return false;
    const src = el.currentSrc || el.src || '';
    if (!src) return true;
    // Check cross-origin security before calling createMediaElementSource (which otherwise zeros CORS audio)
    try {
      if (typeof el.captureStream === 'function') {
        const s = el.captureStream();
        s.getTracks().forEach((t) => {
          try { t.stop(); } catch {}
        });
        return true;
      }
    } catch (err) {
      if (err && (err.name === 'SecurityError' || /cross-origin/i.test(String(err.message || '')))) {
        corsTaintedEls.add(el);
        return false;
      }
    }
    try {
      const u = new URL(src, location.href);
      if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== location.origin && !el.crossOrigin) {
        corsTaintedEls.add(el);
        return false;
      }
    } catch {}
    return true;
  }

  function attachElementTap(el) {
    if (USE_OS_CAPTURE || capturedEls.has(el) || corsTaintedEls.has(el)) return;
    if (el.readyState < 2) return;

    if (!canTapViaWebAudioWithoutBreaking(el)) {
      return;
    }

    capturedEls.add(el);
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      if (!mediaCaptureCtx) {
        mediaCaptureCtx = new AudioCtor({ sampleRate: 24000 });
      }
      if (mediaCaptureCtx.state === 'suspended') {
        mediaCaptureCtx.resume().catch(() => {});
      }
      const source = mediaCaptureCtx.createMediaElementSource(el);
      const processor = mediaCaptureCtx.createScriptProcessor(2048, 1, 1);
      source.__zenInternal = true;
      processor.__zenInternal = true;

      let silentFrames = 0;
      let nonSilentFrames = 0;

      processor.onaudioprocess = (ev) => {
        if (el.paused || el.ended || el.muted || window.__zenVmMuted) return;
        const input = ev.inputBuffer.getChannelData(0);
        const sent = emitAudioFloat32(input, mediaCaptureCtx.sampleRate || 24000);
        if (sent) {
          silentFrames = 0;
          nonSilentFrames++;
          window.__zenAudioCorsBlocked = false;
        } else if (el.readyState >= 3 && el.currentTime > 0.25) {
          silentFrames++;
          const src = el.currentSrc || el.src || '';
          if (silentFrames > 24 && nonSilentFrames === 0 && /^https?:/i.test(src)) {
            corsTaintedEls.add(el);
            window.__zenAudioCorsBlocked = true;
          }
        }
      };

      source.connect(processor);
      processor.connect(mediaCaptureCtx.destination);
      source.connect(mediaCaptureCtx.destination);
    } catch {
      corsTaintedEls.add(el);
      window.__zenAudioCorsBlocked = true;
    }
  }

  function inspectMedia() {
    const els = getAllMediaElements();
    const active = els.find((el) => !el.paused && !el.ended) || els[0];
    const webAudioActive = Date.now() - lastWebAudioAt < 1800;

    if (!active) {
      if (!USE_OS_CAPTURE) {
        emitCorsMedia({ active: false, playing: false, src: '' });
      }
      if (webAudioActive) {
        emitStatus({
          hasMedia: true,
          playing: true,
          muted: Boolean(window.__zenVmMuted),
          volume: Number(window.__zenVmVolume ?? 1),
          audioMode: USE_OS_CAPTURE ? 'pulseaudio' : 'live',
        });
      } else {
        emitStatus({ hasMedia: false, playing: false, muted: Boolean(window.__zenVmMuted), volume: Number(window.__zenVmVolume ?? 1), audioMode: 'idle' });
      }
      return;
    }

    const playing = !active.paused && !active.ended;
    if (playing) {
      attachElementTap(active);
    }

    const isCorsTainted = corsTaintedEls.has(active);
    const activeSrc = active.currentSrc || active.src || '';

    if (!USE_OS_CAPTURE) {
      if (playing && isCorsTainted && /^https?:/i.test(activeSrc)) {
        emitCorsMedia({
          active: true,
          playing: true,
          src: activeSrc,
          currentTime: Number(active.currentTime || 0),
          muted: Boolean(active.muted || window.__zenVmMuted),
        });
      } else {
        emitCorsMedia({ active: false, playing: false, src: '' });
      }
    }

    emitStatus({
      hasMedia: true,
      playing,
      muted: Boolean(active.muted || window.__zenVmMuted),
      volume: Number(active.volume ?? 1),
      audioMode: USE_OS_CAPTURE
        ? 'pulseaudio'
        : isCorsTainted
          ? (/^https?:/i.test(activeSrc) ? 'sidecar' : 'cors-protected')
          : 'live',
      duration: Number.isFinite(active.duration) ? Math.round(active.duration) : 0,
      currentTime: Number.isFinite(active.currentTime) ? Math.round(active.currentTime) : 0,
    });
  }

  window.__zenControlMedia = (action, value) => {
    if (action === 'setMuted') {
      window.__zenVmMuted = Boolean(value);
    } else if (action === 'setVolume' && typeof value === 'number') {
      window.__zenVmVolume = Math.max(0, Math.min(1, value));
    }
    const els = getAllMediaElements();
    for (const el of els) {
      if (action === 'togglePlay') {
        if (el.paused) el.play().catch(() => {});
        else el.pause();
      } else if (action === 'setVolume' && typeof value === 'number') {
        el.volume = Math.max(0, Math.min(1, value));
      } else if (action === 'setMuted') {
        el.muted = Boolean(value);
      }
    }
    setTimeout(inspectMedia, 60);
  };

  // Bridge File System Access API (window.showOpenFilePicker) into native <input type="file">
  // so modern Import buttons automatically open the host OS file manager picker
  if (!window.__zenFilePickerBridge) {
    window.__zenFilePickerBridge = true;
    window.showOpenFilePicker = function (options) {
      return new Promise((resolve, reject) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.style.position = 'fixed';
        input.style.left = '-9999px';
        input.style.top = '-9999px';
        input.style.opacity = '0';
        input.multiple = Boolean(options && options.multiple);
        try {
          if (options && Array.isArray(options.types)) {
            const accepts = [];
            for (const t of options.types) {
              if (t && t.accept && typeof t.accept === 'object') {
                for (const mime of Object.keys(t.accept)) {
                  const exts = t.accept[mime];
                  if (Array.isArray(exts)) accepts.push(...exts);
                  else if (typeof exts === 'string') accepts.push(exts);
                  if (mime) accepts.push(mime);
                }
              }
            }
            if (accepts.length > 0) input.accept = accepts.join(',');
          }
        } catch {}

        let settled = false;
        const cleanup = () => {
          try { input.remove(); } catch {}
        };
        input.addEventListener('change', () => {
          if (settled) return;
          settled = true;
          const files = Array.from(input.files || []);
          cleanup();
          if (files.length === 0) {
            reject(new DOMException('The user aborted a request.', 'AbortError'));
            return;
          }
          resolve(
            files.map((file) => ({
              kind: 'file',
              name: file.name,
              getFile: async () => file,
              isSameEntry: async () => false,
            }))
          );
        });
        input.addEventListener('cancel', () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new DOMException('The user aborted a request.', 'AbortError'));
        });

        (document.body || document.documentElement).appendChild(input);
        input.click();
      });
    };
  }

  setInterval(inspectMedia, 750);
  document.addEventListener('play', inspectMedia, true);
  document.addEventListener('playing', inspectMedia, true);
  document.addEventListener('seeked', () => { lastCorsKey = ''; inspectMedia(); }, true);
  document.addEventListener('pause', inspectMedia, true);
  document.addEventListener('ended', inspectMedia, true);
})();
`;

function resolveConfinedPath(baseDir: string, candidatePath: string): string | null {
  const baseResolved = path.resolve(baseDir);
  const fullResolved = path.resolve(candidatePath);
  if (!fullResolved.startsWith(baseResolved + path.sep)) return null;
  return fullResolved;
}

async function armFileChooserLoop(session: VmSession): Promise<void> {
  while (!session.closed) {
    let chooser: FileChooser;
    try {
      chooser = await session.page.waitForFileChooser({ timeout: 0 });
    } catch {
      break;
    }
    if (session.closed) {
      void chooser.cancel().catch(() => {});
      break;
    }

    while (session.pendingFileChoosers.size >= 5) {
      const oldestKey = session.pendingFileChoosers.keys().next().value;
      if (!oldestKey) break;
      const oldEntry = session.pendingFileChoosers.get(oldestKey);
      session.pendingFileChoosers.delete(oldestKey);
      if (oldEntry) void oldEntry.chooser.cancel().catch(() => {});
    }

    const requestId = crypto.randomUUID();
    const multiple = chooser.isMultiple();
    session.pendingFileChoosers.set(requestId, {
      requestId,
      chooser,
      multiple,
      stagedPaths: [],
      createdAt: Date.now(),
    });

    resetIdleTimer(session);
    sendJson(session.ws, {
      type: 'fileChooser',
      requestId,
      multiple,
    });
  }
}

export function getVmDownloadFile(
  sessionId: string,
  guid: string
): { filePath: string; filename: string; bytes: number } | null {
  if (!isValidMirrorId(sessionId) || !isValidVmTransferId(guid)) return null;
  const session = sessions.get(sessionId);
  if (!session || session.closed) return null;

  const entry = session.downloads.get(guid);
  if (!entry || !entry.ready) return null;

  const confined = resolveConfinedPath(session.downloadDir, entry.filePath);
  if (!confined) return null;

  try {
    const stat = fs.statSync(confined);
    if (!stat.isFile() || stat.size > MAX_VM_DOWNLOAD_BYTES) return null;
    return {
      filePath: confined,
      filename: entry.filename,
      bytes: stat.size,
    };
  } catch {
    return null;
  }
}

export async function stageVmUploadFile(
  sessionId: string,
  requestId: string,
  rawFilename: string,
  data: Buffer,
  finalize: boolean
): Promise<{ ok: boolean; finalized: boolean; fileCount: number; error?: string; status?: number }> {
  if (!isValidMirrorId(sessionId) || !isValidVmTransferId(requestId)) {
    return { ok: false, finalized: false, fileCount: 0, error: 'Invalid upload identifier.', status: 400 };
  }
  const session = sessions.get(sessionId);
  if (!session || session.closed) {
    return { ok: false, finalized: false, fileCount: 0, error: 'Live VM session not found.', status: 404 };
  }
  const entry = session.pendingFileChoosers.get(requestId);
  if (!entry) {
    return {
      ok: false,
      finalized: false,
      fileCount: 0,
      error: 'No matching file picker request is active in this Live VM session.',
      status: 404,
    };
  }
  if (!Buffer.isBuffer(data) || data.byteLength === 0) {
    return { ok: false, finalized: false, fileCount: entry.stagedPaths.length, error: 'Uploaded file is empty.', status: 400 };
  }
  if (data.byteLength > MAX_VM_UPLOAD_BYTES) {
    return {
      ok: false,
      finalized: false,
      fileCount: entry.stagedPaths.length,
      error: 'File exceeds the 25 MB VM upload limit.',
      status: 413,
    };
  }
  if (entry.stagedPaths.length >= MAX_VM_UPLOAD_FILES) {
    return {
      ok: false,
      finalized: false,
      fileCount: entry.stagedPaths.length,
      error: 'Maximum of 10 files per import reached.',
      status: 400,
    };
  }
  if (!entry.multiple && entry.stagedPaths.length >= 1) {
    return {
      ok: false,
      finalized: false,
      fileCount: entry.stagedPaths.length,
      error: 'This site only accepts a single file.',
      status: 400,
    };
  }

  resetIdleTimer(session);
  const safeName = sanitizeTransferFilename(rawFilename, 'upload.bin');
  const reqDir = resolveConfinedPath(session.uploadDir, path.join(session.uploadDir, requestId));
  if (!reqDir) {
    return { ok: false, finalized: false, fileCount: entry.stagedPaths.length, error: 'Invalid upload directory.', status: 400 };
  }
  fs.mkdirSync(reqDir, { recursive: true });
  let candidatePath = resolveConfinedPath(reqDir, path.join(reqDir, safeName));
  if (!candidatePath) {
    return { ok: false, finalized: false, fileCount: entry.stagedPaths.length, error: 'Invalid upload file path.', status: 400 };
  }
  if (fs.existsSync(candidatePath)) {
    const ext = path.extname(safeName);
    const stem = ext ? safeName.slice(0, -ext.length) : safeName;
    candidatePath = resolveConfinedPath(reqDir, path.join(reqDir, `${stem}-${entry.stagedPaths.length + 1}${ext}`));
    if (!candidatePath) {
      return { ok: false, finalized: false, fileCount: entry.stagedPaths.length, error: 'Invalid upload file path.', status: 400 };
    }
  }

  fs.writeFileSync(candidatePath, data);
  entry.stagedPaths.push(candidatePath);

  if (!finalize) {
    return { ok: true, finalized: false, fileCount: entry.stagedPaths.length };
  }

  session.pendingFileChoosers.delete(requestId);
  try {
    await entry.chooser.accept(entry.stagedPaths);
    return { ok: true, finalized: true, fileCount: entry.stagedPaths.length };
  } catch (err) {
    return {
      ok: false,
      finalized: false,
      fileCount: entry.stagedPaths.length,
      error: err instanceof Error ? err.message : 'Failed to deliver selected file to VM page.',
      status: 409,
    };
  }
}

export async function createVmSession(
  initialUrl: string,
  width: number,
  height: number,
  assertPublicDestination: PublicUrlAsserter
): Promise<{ sessionId: string; url: string; title: string }> {
  const candidates = resolveChromiumExecutables();
  if (candidates.length === 0) {
    throw new Error(
      'No executable Chromium binary was found on this host. Deploy with the included Dockerfile or set PUPPETEER_EXECUTABLE_PATH to a valid Chromium file.'
    );
  }

  // Validate initial destination against SSRF rules before launching browser
  const safeUrl = await assertPublicDestination(initialUrl);

  // Evict oldest session if at cap
  if (sessions.size >= MAX_VM_SESSIONS) {
    const oldest = Array.from(sessions.values()).sort((a, b) => a.lastActive - b.lastActive)[0];
    if (oldest) await destroyVmSession(oldest.id);
  }

  const safeWidth = clampDim(width, 1280);
  const safeHeight = clampDim(height, 760);
  const id = crypto.randomUUID();

  const baseLaunchArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu-sandbox',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-blink-features=AutomationControlled',
    '--lang=en-US,en',
    `--window-size=${safeWidth},${safeHeight}`,
  ];

  let browser: Browser | null = null;
  let lastLaunchError: unknown = null;
  let chosenPulseSink: { sinkName: string; moduleId: string } | null = null;

  for (const candidate of candidates) {
    const pulseInfo = !candidate.isHeadlessShell ? createPulseSink(id) : null;
    const launchEnv = pulseInfo ? { ...process.env, PULSE_SINK: pulseInfo.sinkName } : process.env;
    try {
      browser = await puppeteer.launch({
        executablePath: candidate.path,
        headless: candidate.isHeadlessShell ? 'shell' : true,
        args: baseLaunchArgs,
        env: launchEnv,
        defaultViewport: { width: safeWidth, height: safeHeight, deviceScaleFactor: 1 },
      });
      chosenPulseSink = pulseInfo;
      break;
    } catch (err) {
      if (pulseInfo?.moduleId) {
        const { pactl } = getPulseBinaries();
        if (pactl) {
          try {
            execFileSync(pactl, ['unload-module', pulseInfo.moduleId], { stdio: 'ignore', timeout: 1500 });
          } catch {
            // ignore
          }
        }
      }
      lastLaunchError = err;
    }
  }

  if (!browser) {
    cachedCandidates = null;
    const detail = lastLaunchError instanceof Error ? lastLaunchError.message : 'Unknown launch failure.';
    throw new Error(
      `Could not launch Chromium for Live VM (${detail}). Switch to Site Mirror or Reader View, or deploy with the included Dockerfile on Render.`
    );
  }

  const pages = await browser.pages();
  const page = pages[0] ?? (await browser.newPage());
  const cdp = await page.createCDPSession();
  const browserCdp = await browser.target().createCDPSession();

  const vmRootDir = path.join(os.tmpdir(), 'chrome-zen-vm', id);
  const downloadDir = path.join(vmRootDir, 'downloads');
  const uploadDir = path.join(vmRootDir, 'uploads');
  fs.mkdirSync(downloadDir, { recursive: true });
  fs.mkdirSync(uploadDir, { recursive: true });

  const session: VmSession = {
    id,
    browser,
    page,
    cdp,
    browserCdp,
    ws: null,
    url: safeUrl.toString(),
    title: safeUrl.hostname,
    width: safeWidth,
    height: safeHeight,
    lastActive: Date.now(),
    idleTimer: null,
    screencastActive: false,
    audioEnabled: true,
    volume: 1,
    closed: false,
    vmRootDir,
    downloadDir,
    uploadDir,
    downloads: new Map(),
    pendingFileChoosers: new Map(),
    pulseSinkName: chosenPulseSink?.sinkName ?? null,
    pulseModuleId: chosenPulseSink?.moduleId ?? null,
    parecProc: null,
    sidecar: null,
    sidecarGen: 0,
    lastAudioPacketAt: 0,
  };

  sessions.set(id, session);
  resetIdleTimer(session);

  if (session.pulseSinkName) {
    startPulseCapture(session);
  }

  // Intercept browser downloads across all targets & iframes cleanly
  await browserCdp
    .send('Browser.setDownloadBehavior', {
      behavior: 'allowAndName',
      downloadPath: downloadDir,
      eventsEnabled: true,
    })
    .catch(() => {});

  browserCdp.on(
    'Browser.downloadWillBegin',
    (ev: { guid?: string; suggestedFilename?: string }) => {
      if (session.closed || !ev.guid || !isValidVmTransferId(ev.guid)) return;
      const confined = resolveConfinedPath(session.downloadDir, path.join(session.downloadDir, ev.guid));
      if (!confined) return;
      const filename = sanitizeTransferFilename(ev.suggestedFilename, 'download');
      while (session.downloads.size >= 20) {
        const oldestKey = session.downloads.keys().next().value;
        if (!oldestKey) break;
        const old = session.downloads.get(oldestKey);
        session.downloads.delete(oldestKey);
        if (old?.filePath) {
          try {
            fs.unlinkSync(old.filePath);
          } catch {
            // ignore
          }
        }
      }
      session.downloads.set(ev.guid, {
        guid: ev.guid,
        filename,
        filePath: confined,
        bytes: 0,
        ready: false,
        createdAt: Date.now(),
      });
    }
  );

  browserCdp.on(
    'Browser.downloadProgress',
    (ev: { guid?: string; state?: string; filePath?: string; receivedBytes?: number }) => {
      if (session.closed || !ev.guid || !isValidVmTransferId(ev.guid)) return;
      const entry = session.downloads.get(ev.guid);
      if (!entry) return;

      if (ev.state === 'canceled') {
        session.downloads.delete(ev.guid);
        try {
          if (fs.existsSync(entry.filePath)) fs.unlinkSync(entry.filePath);
        } catch {
          // ignore
        }
        return;
      }

      if (ev.state === 'completed') {
        const candidatePath =
          typeof ev.filePath === 'string' && ev.filePath.trim() ? ev.filePath : entry.filePath;
        const confined = resolveConfinedPath(session.downloadDir, candidatePath);
        if (!confined) {
          session.downloads.delete(ev.guid);
          return;
        }
        try {
          const stat = fs.statSync(confined);
          if (!stat.isFile() || stat.size > MAX_VM_DOWNLOAD_BYTES) {
            session.downloads.delete(ev.guid);
            try {
              fs.unlinkSync(confined);
            } catch {
              // ignore
            }
            sendJson(session.ws, {
              type: 'error',
              message: 'Downloaded file exceeded the 100 MB safety limit.',
            });
            return;
          }
          entry.filePath = confined;
          entry.bytes = stat.size;
          entry.ready = true;
          resetIdleTimer(session);
          sendJson(session.ws, {
            type: 'downloadReady',
            guid: entry.guid,
            filename: entry.filename,
            bytes: entry.bytes,
            downloadUrl: `/api/vm/session/${session.id}/download/${entry.guid}`,
          });
        } catch {
          session.downloads.delete(ev.guid);
        }
      }
    }
  );

  void armFileChooserLoop(session);

  await page.setUserAgent(VM_USER_AGENT);
  await page.setExtraHTTPHeaders({
    'Accept-Language': 'en-US,en;q=0.9',
  });
  await page.evaluateOnNewDocument(() => {
    try {
      Object.defineProperty(navigator, 'language', { get: () => 'en-US' });
      Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
    } catch {
      // ignore
    }
  });
  await page.setViewport({ width: safeWidth, height: safeHeight, deviceScaleFactor: 1 });

  // Block requests pointing at private/internal/metadata networks or unsafe schemes
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const reqUrl = req.url();
    if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl === 'about:blank') {
      void req.continue().catch(() => {});
      return;
    }
    const check = isSafeExternalUrl(reqUrl);
    if (!check.safe) {
      void req.abort('blockedbyclient').catch(() => {});
      return;
    }
    void req.continue().catch(() => {});
  });

  // Expose safe bridge functions for live VM media status & PCM audio chunks
  await page.exposeFunction('__zenMediaStatus', (status: Record<string, unknown>) => {
    sendJson(session.ws, { type: 'media', ...status });
  });
  await page.exposeFunction('__zenAudioChunk', (base64Pcm: string, sampleRate: number) => {
    if (!session.audioEnabled || !session.ws || session.ws.readyState !== 1) return;
    try {
      const pcmBuf = Buffer.from(base64Pcm, 'base64');
      sendBinaryPcm(session, pcmBuf, typeof sampleRate === 'number' ? sampleRate : PCM_TARGET_RATE);
    } catch {
      // ignore invalid base64 chunk
    }
  });
  await page.exposeFunction(
    '__zenCorsMedia',
    (payload: { active?: boolean; playing?: boolean; src?: string; currentTime?: number; muted?: boolean }) => {
      void syncFfmpegSidecar(session, payload, assertPublicDestination);
    }
  );

  if (session.pulseSinkName) {
    await page.evaluateOnNewDocument('window.__zenUseOsAudioCapture = true;');
  }
  await page.evaluateOnNewDocument(VM_MEDIA_BRIDGE_SCRIPT);

  // Sync live URL and title back to Chrome Zen address bar & tab
  const syncMeta = async () => {
    if (session.closed) return;
    try {
      const currentUrl = page.url();
      const currentTitle = (await page.title()) || currentUrl;
      if (currentUrl && currentUrl !== 'about:blank') {
        session.url = currentUrl;
        session.title = currentTitle;
        sendJson(session.ws, { type: 'meta', url: currentUrl, title: currentTitle });
      }
    } catch {
      // ignore navigation mid-flight
    }
  };

  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      stopFfmpegSidecar(session);
      void syncMeta();
    }
  });
  page.on('load', () => {
    void syncMeta();
  });

  // Wire CDP screencast frames to attached WebSocket client
  cdp.on('Page.screencastFrame', async (ev) => {
    if (session.closed) return;
    try {
      await cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId });
    } catch {
      // ignore
    }
    if (session.ws && session.ws.readyState === 1) {
      sendJson(session.ws, {
        type: 'frame',
        data: ev.data,
        width: ev.metadata.deviceWidth,
        height: ev.metadata.deviceHeight,
      });
    }
  });

  // Navigate to initial URL (do not fail session creation if slow SPA keeps loading resources)
  try {
    await page.goto(safeUrl.toString(), { waitUntil: 'domcontentloaded', timeout: 20000 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Navigation timed out';
    if (!/timeout/i.test(msg)) {
      await destroyVmSession(id);
      throw err;
    }
  }

  await syncMeta();
  return { sessionId: session.id, url: session.url, title: session.title };
}

async function startScreencast(session: VmSession) {
  if (session.closed) return;
  try {
    if (session.screencastActive) {
      await session.cdp.send('Page.stopScreencast').catch(() => {});
    }
    await session.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 74,
      maxWidth: session.width,
      maxHeight: session.height,
      everyNthFrame: 1,
    });
    session.screencastActive = true;
    const shot = await session.cdp.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 74,
    });
    sendJson(session.ws, {
      type: 'frame',
      data: shot.data,
      width: session.width,
      height: session.height,
    });
  } catch {
    // ignore transient CDP error
  }
}

function isSameOriginUpgrade(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser local clients
  const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : '';
  const host = (forwardedHost || req.headers.host || '').split(',')[0].trim().toLowerCase();
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

async function handleVmMessage(
  session: VmSession,
  rawMsg: VmClientMessage,
  assertPublicDestination: PublicUrlAsserter
) {
  resetIdleTimer(session);
  const { page, cdp } = session;

  switch (rawMsg.type) {
    case 'ping': {
      sendJson(session.ws, { type: 'pong' });
      break;
    }

    case 'navigate': {
      if (!rawMsg.url) break;
      try {
        const safe = await assertPublicDestination(rawMsg.url);
        stopFfmpegSidecar(session);
        sendJson(session.ws, { type: 'loading', loading: true });
        await page.goto(safe.toString(), { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
        session.url = page.url();
        session.title = (await page.title().catch(() => session.url)) || session.url;
        sendJson(session.ws, { type: 'meta', url: session.url, title: session.title });
      } catch (err) {
        sendJson(session.ws, {
          type: 'error',
          message: err instanceof Error ? err.message : 'Blocked or unreachable URL.',
        });
      } finally {
        sendJson(session.ws, { type: 'loading', loading: false });
      }
      break;
    }

    case 'back': {
      stopFfmpegSidecar(session);
      await page.goBack({ waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => {});
      break;
    }

    case 'forward': {
      stopFfmpegSidecar(session);
      await page.goForward({ waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => {});
      break;
    }

    case 'reload': {
      stopFfmpegSidecar(session);
      sendJson(session.ws, { type: 'loading', loading: true });
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
      sendJson(session.ws, { type: 'loading', loading: false });
      break;
    }

    case 'stop': {
      stopFfmpegSidecar(session);
      await cdp.send('Page.stopLoading').catch(() => {});
      break;
    }

    case 'resize': {
      const w = clampDim(rawMsg.width, session.width);
      const h = clampDim(rawMsg.height, session.height);
      if (w !== session.width || h !== session.height) {
        session.width = w;
        session.height = h;
        await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 }).catch(() => {});
        await startScreencast(session);
      }
      break;
    }

    case 'mouse': {
      const x = typeof rawMsg.x === 'number' ? Math.max(0, Math.min(session.width, rawMsg.x)) : 0;
      const y = typeof rawMsg.y === 'number' ? Math.max(0, Math.min(session.height, rawMsg.y)) : 0;
      const button = rawMsg.button === 'right' || rawMsg.button === 'middle' ? rawMsg.button : 'left';

      if (rawMsg.action === 'move') {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }).catch(() => {});
      } else if (rawMsg.action === 'down') {
        await cdp
          .send('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            x,
            y,
            button,
            clickCount: rawMsg.clickCount || 1,
          })
          .catch(() => {});
      } else if (rawMsg.action === 'up') {
        await cdp
          .send('Input.dispatchMouseEvent', {
            type: 'mouseReleased',
            x,
            y,
            button,
            clickCount: rawMsg.clickCount || 1,
          })
          .catch(() => {});
      } else if (rawMsg.action === 'click') {
        await page.mouse.click(x, y, { button, count: 1 }).catch(() => {});
      } else if (rawMsg.action === 'dblclick') {
        await page.mouse.click(x, y, { button: 'left', count: 2 }).catch(() => {});
      } else if (rawMsg.action === 'wheel') {
        await cdp
          .send('Input.dispatchMouseEvent', {
            type: 'mouseWheel',
            x,
            y,
            deltaX: Number(rawMsg.deltaX || 0),
            deltaY: Number(rawMsg.deltaY || 0),
          })
          .catch(() => {});
      }
      break;
    }

    case 'key': {
      const key = rawMsg.key || '';
      const keyType = rawMsg.keyType || 'keyDown';
      const modifiers = Number(rawMsg.modifiers || 0);
      try {
        if (keyType === 'char' && rawMsg.text) {
          await cdp.send('Input.insertText', { text: rawMsg.text });
        } else if (keyType === 'keyDown') {
          if (key.length === 1 && modifiers === 0) {
            await page.keyboard.type(key);
          } else {
            await page.keyboard.down(key as KeyInput).catch(async () => {
              await cdp.send('Input.dispatchKeyEvent', {
                type: 'rawKeyDown',
                key,
                code: rawMsg.code || '',
                windowsVirtualKeyCode: Number(rawMsg.keyCode || 0),
                modifiers,
              });
            });
          }
        } else if (keyType === 'keyUp') {
          await page.keyboard.up(key as KeyInput).catch(async () => {
            await cdp.send('Input.dispatchKeyEvent', {
              type: 'keyUp',
              key,
              code: rawMsg.code || '',
              windowsVirtualKeyCode: Number(rawMsg.keyCode || 0),
              modifiers,
            });
          });
        }
      } catch {
        // ignore unsupported key name
      }
      break;
    }

    case 'paste': {
      if (typeof rawMsg.text === 'string' && rawMsg.text.length > 0) {
        await cdp.send('Input.insertText', { text: rawMsg.text.slice(0, 10000) }).catch(() => {});
      }
      break;
    }

    case 'media': {
      if (rawMsg.action === 'setMuted') {
        session.audioEnabled = !rawMsg.muted;
        for (const frame of page.frames()) {
          await frame
            .evaluate(
              (m) => {
                const w = window as unknown as { __zenControlMedia?: (a: string, v?: unknown) => void };
                w.__zenControlMedia?.('setMuted', m);
              },
              Boolean(rawMsg.muted)
            )
            .catch(() => {});
        }
      } else if (rawMsg.action === 'setVolume') {
        const vol = Math.max(0, Math.min(1, Number(rawMsg.volume ?? 1)));
        session.volume = vol;
        for (const frame of page.frames()) {
          await frame
            .evaluate(
              (v) => {
                const w = window as unknown as { __zenControlMedia?: (a: string, v?: unknown) => void };
                w.__zenControlMedia?.('setVolume', v);
              },
              vol
            )
            .catch(() => {});
        }
      } else if (rawMsg.action === 'togglePlay') {
        for (const frame of page.frames()) {
          await frame
            .evaluate(() => {
              const w = window as unknown as { __zenControlMedia?: (a: string, v?: unknown) => void };
              w.__zenControlMedia?.('togglePlay');
            })
            .catch(() => {});
        }
      }
      break;
    }

    case 'fileChooserCancel': {
      const reqId = typeof rawMsg.requestId === 'string' ? rawMsg.requestId : '';
      if (!isValidVmTransferId(reqId)) break;
      const entry = session.pendingFileChoosers.get(reqId);
      if (!entry) break;
      session.pendingFileChoosers.delete(reqId);
      await entry.chooser.cancel().catch(() => {});
      for (const p of entry.stagedPaths) {
        const confined = resolveConfinedPath(session.uploadDir, p);
        if (confined) {
          try {
            fs.unlinkSync(confined);
          } catch {
            // ignore
          }
        }
      }
      break;
    }
  }
}

export function attachVmWebSocketServer(httpServer: Server, assertPublicDestination: PublicUrlAsserter) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    if (reqUrl.pathname !== '/api/vm/ws') {
      return; // leave Vite or other upgrades alone
    }

    if (!isSameOriginUpgrade(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const sessionId = reqUrl.searchParams.get('sessionId') || '';
    if (!isValidMirrorId(sessionId) || !sessions.has(sessionId)) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, sessionId);
    });
  });

  wss.on('connection', (ws: WebSocket, _req: IncomingMessage, sessionId: string) => {
    const session = sessions.get(sessionId);
    if (!session) {
      ws.close(1008, 'Session expired');
      return;
    }

    if (session.ws && session.ws !== ws) {
      try {
        session.ws.close(1000, 'Replaced by new connection');
      } catch {
        // ignore
      }
    }

    session.ws = ws;
    resetIdleTimer(session);

    sendJson(ws, {
      type: 'ready',
      sessionId: session.id,
      url: session.url,
      title: session.title,
      width: session.width,
      height: session.height,
      audioBackend: session.pulseSinkName ? 'pulseaudio' : 'bridge',
    });

    for (const pending of session.pendingFileChoosers.values()) {
      sendJson(ws, {
        type: 'fileChooser',
        requestId: pending.requestId,
        multiple: pending.multiple,
      });
    }

    void startScreencast(session);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf-8')) as VmClientMessage;
        void handleVmMessage(session, msg, assertPublicDestination);
      } catch {
        // ignore malformed message
      }
    });

    ws.on('close', () => {
      if (session.ws === ws) {
        session.ws = null;
        stopFfmpegSidecar(session);
        void session.cdp.send('Page.stopScreencast').catch(() => {});
        session.screencastActive = false;
      }
    });
  });
}
