import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Volume2,
  VolumeX,
  Play,
  Pause,
  RotateCw,
  ArrowLeft,
  ArrowRight,
  MonitorPlay,
  WifiOff,
  Keyboard,
  Upload,
  Download,
  X,
} from 'lucide-react';

import { decodeVmPcmPacket, formatBytes, readJsonResponse } from '../utils/browserLogic';

interface PuppeteerVmViewProps {
  url: string;
  reloadKey?: number;
  onMetaChange?: (nextUrl: string, nextTitle: string) => void;
  onMediaChange?: (playing: boolean) => void;
  onFallbackToMirror?: () => void;
}

interface VmMediaState {
  hasMedia: boolean;
  playing: boolean;
  muted: boolean;
  volume: number;
  audioMode: 'idle' | 'live' | 'sidecar' | 'pulseaudio' | 'cors-protected';
}

export const PuppeteerVmView: React.FC<PuppeteerVmViewProps> = ({
  url,
  reloadKey = 0,
  onMetaChange,
  onMediaChange,
  onFallbackToMirror,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const lastReloadRef = useRef<number>(reloadKey);
  const vmSizeRef = useRef<{ width: number; height: number }>({ width: 1280, height: 760 });
  const activeUrlRef = useRef<string>(url);
  const connectedUrlRef = useRef<string>('');
  activeUrlRef.current = url;

  // Web Audio playback state for live PCM chunks from the Puppeteer VM
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);

  // Host OS file picker & system download bridge refs
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingChooserRef = useRef<{ requestId: string; multiple: boolean } | null>(null);

  const [status, setStatus] = useState<'starting' | 'connecting' | 'connected' | 'error'>('starting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pageLoading, setPageLoading] = useState(false);
  const [canvasFocused, setCanvasFocused] = useState(false);
  const [vmMuted, setVmMuted] = useState(false);
  const [vmVolume, setVmVolume] = useState(0.8);
  const [audioCtxState, setAudioCtxState] = useState<'uninitialized' | 'suspended' | 'running'>('uninitialized');
  const [media, setMedia] = useState<VmMediaState>({
    hasMedia: false,
    playing: false,
    muted: false,
    volume: 1,
    audioMode: 'idle',
  });
  const [audioChunksReceived, setAudioChunksReceived] = useState(0);
  const [pendingChooser, setPendingChooser] = useState<{ requestId: string; multiple: boolean } | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [recentDownload, setRecentDownload] = useState<{ filename: string; downloadUrl: string; bytes: number } | null>(null);
  const [transferNotice, setTransferNotice] = useState<string | null>(null);

  const vmMutedRef = useRef(vmMuted);
  vmMutedRef.current = vmMuted;
  const vmVolumeRef = useRef(vmVolume);
  vmVolumeRef.current = vmVolume;
  const statusRef = useRef(status);
  statusRef.current = status;
  pendingChooserRef.current = pendingChooser;

  const ensureAudioContext = useCallback((fromUserGesture = false) => {
    if (!audioCtxRef.current) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      const ctx = new AudioCtor();
      const gain = ctx.createGain();
      gain.gain.value = vmMutedRef.current ? 0 : vmVolumeRef.current;
      gain.connect(ctx.destination);
      ctx.onstatechange = () => {
        setAudioCtxState(ctx.state === 'running' ? 'running' : 'suspended');
      };
      audioCtxRef.current = ctx;
      gainNodeRef.current = gain;
      nextPlayTimeRef.current = ctx.currentTime + 0.02;
      setAudioCtxState(ctx.state === 'running' ? 'running' : 'suspended');
    }
    const ctx = audioCtxRef.current;
    if (ctx && ctx.state === 'suspended' && fromUserGesture) {
      void ctx
        .resume()
        .then(() => {
          setAudioCtxState(ctx.state === 'running' ? 'running' : 'suspended');
        })
        .catch(() => {});
    } else if (ctx) {
      setAudioCtxState(ctx.state === 'running' ? 'running' : 'suspended');
    }
    return ctx;
  }, []);

  const scheduleSamples = useCallback(
    (floatData: Float32Array, sampleRate: number) => {
      if (vmMutedRef.current || floatData.length === 0) return;
      const ctx = ensureAudioContext(false);
      const gain = gainNodeRef.current;
      if (!ctx || !gain || ctx.state !== 'running') return;
      try {
        const safeRate = sampleRate >= 8000 && sampleRate <= 192000 ? sampleRate : 24000;
        const buffer = ctx.createBuffer(1, floatData.length, safeRate);
        buffer.getChannelData(0).set(floatData);
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(gain);

        const now = ctx.currentTime;
        // Reset or clamp playhead so slow network bursts never queue stale lag
        if (nextPlayTimeRef.current < now || nextPlayTimeRef.current > now + 0.35) {
          nextPlayTimeRef.current = now + 0.03;
        }
        const startAt = Math.max(now + 0.015, nextPlayTimeRef.current);
        src.start(startAt);
        nextPlayTimeRef.current = startAt + buffer.duration;
      } catch {
        // ignore bad chunk
      }
    },
    [ensureAudioContext]
  );

  const playPcmChunk = useCallback(
    (base64Pcm: string, sampleRate: number) => {
      if (vmMutedRef.current) return;
      try {
        const binary = atob(base64Pcm);
        const len = binary.length / 2;
        if (len <= 0) return;
        const floatData = new Float32Array(len);
        for (let i = 0; i < len; i++) {
          let s = binary.charCodeAt(i * 2) | (binary.charCodeAt(i * 2 + 1) << 8);
          if (s >= 0x8000) s -= 0x10000;
          floatData[i] = s / 0x8000;
        }
        scheduleSamples(floatData, sampleRate);
      } catch {
        // ignore bad chunk
      }
    },
    [scheduleSamples]
  );

  // Sync local Web Audio gain when user adjusts VM Sound slider or Mute
  useEffect(() => {
    if (gainNodeRef.current && audioCtxRef.current) {
      gainNodeRef.current.gain.setTargetAtTime(vmMuted ? 0 : vmVolume, audioCtxRef.current.currentTime, 0.03);
    }
  }, [vmMuted, vmVolume]);

  const sendMsg = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const triggerSystemDownload = useCallback((downloadUrl: string, filename: string) => {
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, []);

  const destroyCurrentSession = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    const oldId = sessionIdRef.current;
    sessionIdRef.current = null;
    if (oldId) {
      void fetch(`/api/vm/session/${encodeURIComponent(oldId)}`, { method: 'DELETE' }).catch(() => {});
    }
    pendingChooserRef.current = null;
    setPendingChooser(null);
    setUploadingFile(false);
    setRecentDownload(null);
    setTransferNotice(null);
    onMediaChange?.(false);
  }, [onMediaChange]);

  const startSession = useCallback(
    async (targetUrl: string) => {
      destroyCurrentSession();
      setStatus('starting');
      setErrorMessage(null);
      setAudioChunksReceived(0);
      setMedia({ hasMedia: false, playing: false, muted: false, volume: 1, audioMode: 'idle' });

      const rect = containerRef.current?.getBoundingClientRect();
      const width = Math.max(640, Math.min(1600, Math.round(rect?.width || 1280)));
      const height = Math.max(420, Math.min(1000, Math.round(rect?.height || 720)));
      vmSizeRef.current = { width, height };

      try {
        let parsed: Awaited<ReturnType<typeof readJsonResponse<{ sessionId?: string; url?: string; title?: string }>>> | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          const res = await fetch('/api/vm/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: targetUrl, width, height }),
          });
          parsed = await readJsonResponse<{ sessionId?: string; url?: string; title?: string }>(
            res,
            'Could not launch Puppeteer VM.'
          );
          if (parsed.ok) break;
          const retryable = parsed.isHtmlFallback || res.status === 502 || res.status === 503 || res.status === 504;
          if (!retryable || attempt === 2) break;
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          if (activeUrlRef.current !== targetUrl && connectedUrlRef.current !== targetUrl) return;
        }
        if (!parsed?.ok || !parsed.data?.sessionId) {
          throw new Error(parsed?.error || 'Could not launch Puppeteer VM.');
        }
        const data = parsed.data;
        const sessionId = data.sessionId;
        if (!sessionId) {
          throw new Error('Live VM returned an incomplete session response.');
        }
        if (activeUrlRef.current !== targetUrl && connectedUrlRef.current !== targetUrl) {
          // Stale session if user navigated away while booting
          void fetch(`/api/vm/session/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }).catch(() => {});
          return;
        }

        sessionIdRef.current = sessionId;
        connectedUrlRef.current = data.url || targetUrl;
        if (data.url && data.title) {
          onMetaChange?.(data.url, data.title);
        }

        setStatus('connecting');
        const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${wsProto}//${window.location.host}/api/vm/ws?sessionId=${encodeURIComponent(sessionId)}`;
        const ws = new WebSocket(wsUrl);
        ws.binaryType = 'arraybuffer';
        wsRef.current = ws;

        ws.onopen = () => {
          setStatus('connected');
          sendMsg({ type: 'resize', width, height });
          sendMsg({ type: 'media', action: 'setMuted', muted: vmMutedRef.current });
          sendMsg({ type: 'media', action: 'setVolume', volume: vmVolumeRef.current });
        };

        ws.onmessage = async (ev) => {
          try {
            if (ev.data instanceof ArrayBuffer || ev.data instanceof Blob) {
              const rawBuf = ev.data instanceof ArrayBuffer ? ev.data : await ev.data.arrayBuffer();
              const parsed = decodeVmPcmPacket(rawBuf);
              if (parsed) {
                setAudioChunksReceived((c) => c + 1);
                scheduleSamples(parsed.samples, parsed.sampleRate);
              }
              return;
            }

            const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
            if (msg.type === 'frame' && typeof msg.data === 'string') {
              const canvas = canvasRef.current;
              if (!canvas) return;
              const img = new Image();
              img.onload = () => {
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
                  canvas.width = img.naturalWidth;
                  canvas.height = img.naturalHeight;
                  vmSizeRef.current = { width: img.naturalWidth, height: img.naturalHeight };
                }
                ctx.drawImage(img, 0, 0);
              };
              img.src = `data:image/jpeg;base64,${msg.data}`;
            } else if (msg.type === 'meta' && typeof msg.url === 'string') {
              connectedUrlRef.current = msg.url;
              onMetaChange?.(msg.url, typeof msg.title === 'string' ? msg.title : msg.url);
            } else if (msg.type === 'loading') {
              setPageLoading(Boolean(msg.loading));
            } else if (msg.type === 'media') {
              const mode = msg.audioMode;
              const nextMedia: VmMediaState = {
                hasMedia: Boolean(msg.hasMedia),
                playing: Boolean(msg.playing),
                muted: Boolean(msg.muted),
                volume: typeof msg.volume === 'number' ? msg.volume : 1,
                audioMode:
                  mode === 'live' ||
                  mode === 'sidecar' ||
                  mode === 'pulseaudio' ||
                  mode === 'cors-protected'
                    ? mode
                    : 'idle',
              };
              setMedia(nextMedia);
              onMediaChange?.(nextMedia.playing);
            } else if (msg.type === 'audio' && typeof msg.pcm === 'string') {
              setAudioChunksReceived((c) => c + 1);
              playPcmChunk(msg.pcm, typeof msg.sampleRate === 'number' ? msg.sampleRate : 24000);
            } else if (msg.type === 'fileChooser' && typeof msg.requestId === 'string') {
              const nextChooser = { requestId: msg.requestId, multiple: Boolean(msg.multiple) };
              pendingChooserRef.current = nextChooser;
              setPendingChooser(nextChooser);
              setTransferNotice(null);
              const input = fileInputRef.current;
              if (input) {
                input.multiple = nextChooser.multiple;
                input.value = '';
                try {
                  input.click();
                } catch {
                  // Fallback button in VM bar handles manual user activation
                }
              }
            } else if (
              msg.type === 'downloadReady' &&
              typeof msg.downloadUrl === 'string' &&
              typeof msg.filename === 'string'
            ) {
              const dl = {
                filename: msg.filename,
                downloadUrl: msg.downloadUrl,
                bytes: typeof msg.bytes === 'number' ? msg.bytes : 0,
              };
              setRecentDownload(dl);
              setTransferNotice(null);
              triggerSystemDownload(dl.downloadUrl, dl.filename);
            } else if (msg.type === 'error' && typeof msg.message === 'string') {
              if (statusRef.current === 'connected') {
                setTransferNotice(msg.message);
              } else {
                setErrorMessage(msg.message);
              }
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onerror = () => {
          setStatus('error');
          setErrorMessage('Live VM WebSocket connection interrupted.');
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            setStatus((prev) => (prev === 'error' ? 'error' : 'error'));
            setErrorMessage((prev) => prev || 'Live VM session closed.');
          }
        };
      } catch (err) {
        setStatus('error');
        setErrorMessage(err instanceof Error ? err.message : 'Unable to start Puppeteer Live VM.');
      }
    },
    [destroyCurrentSession, onMediaChange, onMetaChange, playPcmChunk, scheduleSamples, sendMsg, triggerSystemDownload]
  );

  // Boot VM session initially or navigate existing session when URL changes externally
  useEffect(() => {
    if (!url.startsWith('http')) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      // Only send navigate if user changed address bar to a different URL than Puppeteer's current URL
      if (url !== connectedUrlRef.current) {
        connectedUrlRef.current = url;
        sendMsg({ type: 'navigate', url });
      }
      return;
    }
    void startSession(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  // Handle BrowserFrame Refresh toolbar button
  useEffect(() => {
    if (reloadKey === lastReloadRef.current) return;
    lastReloadRef.current = reloadKey;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      sendMsg({ type: 'reload' });
    } else {
      void startSession(url);
    }
  }, [reloadKey, sendMsg, startSession, url]);

  // Resize observer keeps VM viewport crisp & matched to Chrome Zen pane
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(480, Math.min(1600, Math.round(entry.contentRect.width)));
      const h = Math.max(360, Math.min(1000, Math.round(entry.contentRect.height)));
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        sendMsg({ type: 'resize', width: w, height: h });
      }, 280);
    });
    ro.observe(el);
    return () => {
      if (timer) clearTimeout(timer);
      ro.disconnect();
    };
  }, [sendMsg]);

  // Cancel pending VM file chooser if user closes the OS file manager without choosing a file
  useEffect(() => {
    const input = fileInputRef.current;
    if (!input) return;
    const handleNativeCancel = () => {
      const active = pendingChooserRef.current;
      if (!active) return;
      pendingChooserRef.current = null;
      setPendingChooser(null);
      sendMsg({ type: 'fileChooserCancel', requestId: active.requestId });
    };
    input.addEventListener('cancel', handleNativeCancel);
    return () => {
      input.removeEventListener('cancel', handleNativeCancel);
    };
  }, [sendMsg]);

  // Clean shutdown on unmount
  useEffect(() => {
    return () => {
      destroyCurrentSession();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [destroyCurrentSession]);

  const toVmCoords = (e: React.MouseEvent<HTMLCanvasElement> | React.WheelEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = vmSizeRef.current.width / Math.max(1, rect.width);
    const scaleY = vmSizeRef.current.height / Math.max(1, rect.height);
    return {
      x: Math.round((e.clientX - rect.left) * scaleX),
      y: Math.round((e.clientY - rect.top) * scaleY),
    };
  };

  const buttonFromMouse = (btn: number): 'left' | 'middle' | 'right' => {
    if (btn === 2) return 'right';
    if (btn === 1) return 'middle';
    return 'left';
  };

  const modifiersFromEvent = (e: React.KeyboardEvent) => {
    let mod = 0;
    if (e.altKey) mod |= 1;
    if (e.ctrlKey) mod |= 2;
    if (e.metaKey) mod |= 4;
    if (e.shiftKey) mod |= 8;
    return mod;
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = toVmCoords(e);
    sendMsg({ type: 'mouse', action: 'move', x, y });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    ensureAudioContext(true);
    canvasRef.current?.focus();
    const { x, y } = toVmCoords(e);
    const button = buttonFromMouse(e.button);
    sendMsg({ type: 'mouse', action: 'down', x, y, button, clickCount: e.detail || 1 });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = toVmCoords(e);
    const button = buttonFromMouse(e.button);
    sendMsg({ type: 'mouse', action: 'up', x, y, button, clickCount: e.detail || 1 });
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    canvasRef.current?.focus();
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const { x, y } = toVmCoords(e);
    sendMsg({ type: 'mouse', action: 'wheel', x, y, deltaX: e.deltaX, deltaY: e.deltaY });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    ensureAudioContext(true);
    // Allow paste shortcut to trigger native onPaste handler
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    sendMsg({
      type: 'key',
      keyType: 'keyDown',
      key: e.key,
      code: e.code,
      keyCode: e.keyCode,
      modifiers: modifiersFromEvent(e),
    });
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.stopPropagation();
    sendMsg({
      type: 'key',
      keyType: 'keyUp',
      key: e.key,
      code: e.code,
      keyCode: e.keyCode,
      modifiers: modifiersFromEvent(e),
    });
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (text) {
      sendMsg({ type: 'paste', text });
    }
  };

  const toggleVmMute = () => {
    ensureAudioContext(true);
    const nextMuted = !vmMuted;
    setVmMuted(nextMuted);
    sendMsg({ type: 'media', action: 'setMuted', muted: nextMuted });
  };

  const handleVolumeChange = (nextVol: number) => {
    ensureAudioContext(true);
    setVmVolume(nextVol);
    if (nextVol > 0 && vmMuted) setVmMuted(false);
    sendMsg({ type: 'media', action: 'setVolume', volume: nextVol });
  };

  const handleCancelFileChooser = useCallback(() => {
    const active = pendingChooserRef.current;
    pendingChooserRef.current = null;
    setPendingChooser(null);
    if (active) {
      sendMsg({ type: 'fileChooserCancel', requestId: active.requestId });
    }
  }, [sendMsg]);

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    const active = pendingChooserRef.current;
    const sid = sessionIdRef.current;
    if (!active || !sid) return;

    if (files.length === 0) {
      handleCancelFileChooser();
      return;
    }

    setUploadingFile(true);
    setTransferNotice(null);
    try {
      const maxFiles = active.multiple ? files.slice(0, 10) : files.slice(0, 1);
      for (let i = 0; i < maxFiles.length; i++) {
        const file = maxFiles[i];
        const finalize = i === maxFiles.length - 1 ? '1' : '0';
        const res = await fetch(
          `/api/vm/session/${encodeURIComponent(sid)}/upload/${encodeURIComponent(active.requestId)}?finalize=${finalize}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-File-Name': encodeURIComponent(file.name),
            },
            body: file,
          }
        );
        const uploaded = await readJsonResponse(res, 'Could not import selected file into VM.');
        if (!uploaded.ok) {
          throw new Error(uploaded.error || 'Could not import selected file into VM.');
        }
      }
      pendingChooserRef.current = null;
      setPendingChooser(null);
      setTransferNotice(
        maxFiles.length === 1
          ? `Imported ${maxFiles[0].name}`
          : `Imported ${maxFiles.length} files`
      );
    } catch (err) {
      setTransferNotice(err instanceof Error ? err.message : 'File import failed.');
    } finally {
      setUploadingFile(false);
    }
  };

  const needsGestureUnlock = !vmMuted && audioCtxState === 'suspended' && (audioChunksReceived > 0 || media.playing);

  return (
    <div
      onPointerDown={() => ensureAudioContext(true)}
      className="flex-1 min-h-0 flex flex-col bg-[#16131D]"
    >
      {/* Compact VM Control & Audio Strip */}
      <div className="bg-[#F6F3FA] border-b border-[#E3DBEE] px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 text-[#4A237A] font-medium whitespace-nowrap">
            <MonitorPlay className="w-3.5 h-3.5" />
            <span>Live VM</span>
          </div>
          <span className="text-[11px] text-[#655B75] truncate">
            {status === 'starting' && 'Launching interactive Chromium VM…'}
            {status === 'connecting' && 'Connecting live stream…'}
            {status === 'connected' &&
              (pageLoading
                ? 'Loading page…'
                : 'Interactive JS, clicks, double-click, right-click, keyboard & sound active')}
            {status === 'error' && (errorMessage || 'Disconnected')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* VM Internal Nav */}
          <div className="inline-flex items-center gap-0.5 rounded-lg bg-white border border-[#DED7EA] p-0.5">
            <button
              type="button"
              onClick={() => sendMsg({ type: 'back' })}
              aria-label="VM Back"
              title="Back inside Live VM"
              className="p-1 rounded hover:bg-[#F2EEF8] text-[#4E465E]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => sendMsg({ type: 'forward' })}
              aria-label="VM Forward"
              title="Forward inside Live VM"
              className="p-1 rounded hover:bg-[#F2EEF8] text-[#4E465E]"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => (status === 'connected' ? sendMsg({ type: 'reload' }) : void startSession(url))}
              aria-label="VM Reload"
              title="Reload inside Live VM"
              className="p-1 rounded hover:bg-[#F2EEF8] text-[#4E465E]"
            >
              <RotateCw className={`w-3.5 h-3.5 ${pageLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Media Play/Pause when page has <video>/<audio> */}
          {media.hasMedia && (
            <button
              type="button"
              onClick={() => {
                ensureAudioContext(true);
                sendMsg({ type: 'media', action: 'togglePlay' });
              }}
              className="flex items-center gap-1 px-2 py-1 rounded-lg border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] text-[#4A237A] font-medium"
              title={media.playing ? 'Pause VM media' : 'Play VM media'}
            >
              {media.playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{media.playing ? 'Pause' : 'Play'}</span>
            </button>
          )}

          {/* One-click unlock if browser autoplay paused audio output */}
          {needsGestureUnlock && (
            <button
              type="button"
              onClick={() => ensureAudioContext(true)}
              aria-label="Click to enable VM sound"
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#4A237A] hover:bg-[#3A1B61] text-white font-medium"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Enable Sound</span>
            </button>
          )}

          {/* VM Sound Toggle + Volume */}
          <div className="flex items-center gap-1.5 rounded-lg bg-white border border-[#DED7EA] px-2 py-1">
            <button
              type="button"
              onClick={toggleVmMute}
              aria-label={vmMuted ? 'Unmute VM sound' : 'Mute VM sound'}
              title={
                media.audioMode === 'cors-protected' && audioChunksReceived === 0
                  ? 'Media audio is protected by the site origin — playback still runs in VM'
                  : 'Toggle Puppeteer VM sound'
              }
              className="text-[#4A237A] hover:text-[#3A1B61]"
            >
              {vmMuted ? <VolumeX className="w-3.5 h-3.5 text-[#7D748E]" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={vmMuted ? 0 : vmVolume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label="VM sound volume"
              className="w-16 accent-[#4A237A] cursor-pointer"
            />
            {audioChunksReceived > 0 && !vmMuted && (
              <span className="text-[10px] text-[#4A237A] font-medium">
                {audioCtxState === 'running' ? 'Sound On' : 'Audio'}
              </span>
            )}
          </div>

          <span
            className={`hidden md:inline-flex items-center gap-1 text-[10.5px] px-2 py-0.5 rounded-md ${
              canvasFocused ? 'bg-[#ECE7F6] text-[#4A237A]' : 'text-[#7D748E]'
            }`}
            title="Click the live screen to send keyboard input"
          >
            <Keyboard className="w-3 h-3" />
            <span>{canvasFocused ? 'Typing active' : 'Click to type'}</span>
          </span>
        </div>
      </div>

      {/* Hidden native OS file picker driven by VM fileChooser requests */}
      <input
        ref={fileInputRef}
        type="file"
        aria-label="Choose file to import into Live VM"
        multiple={Boolean(pendingChooser?.multiple)}
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Active OS File Transfer Bar (Import prompt or System Download confirmation) */}
      {(pendingChooser || uploadingFile || recentDownload || transferNotice) && (
        <div className="bg-[#EFEAF8] border-b border-[#DED5EE] px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            {pendingChooser && (
              <div className="flex items-center gap-2">
                <span className="text-[#2E223D] font-medium">
                  {uploadingFile
                    ? 'Uploading selected file to VM…'
                    : pendingChooser.multiple
                      ? 'Site requested files from your computer'
                      : 'Site requested a file from your computer'}
                </span>
                <button
                  type="button"
                  disabled={uploadingFile}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#4A237A] hover:bg-[#3A1B61] disabled:opacity-50 text-white font-medium whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{pendingChooser.multiple ? 'Choose Files' : 'Choose File'}</span>
                </button>
                <button
                  type="button"
                  disabled={uploadingFile}
                  onClick={handleCancelFileChooser}
                  className="px-2.5 py-1 rounded-lg border border-[#D4C9E8] bg-white hover:bg-[#F7F4FC] text-[#4E465E] font-medium whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            )}

            {recentDownload && (
              <div className="flex items-center gap-2 text-[#2E223D]">
                <Download className="w-3.5 h-3.5 text-[#4A237A] shrink-0" />
                <span className="truncate max-w-[260px] font-medium">
                  Downloaded {recentDownload.filename}
                </span>
                {recentDownload.bytes > 0 && (
                  <span className="text-[#655B75] tabular-nums">
                    · {formatBytes(recentDownload.bytes)}
                  </span>
                )}
                <a
                  href={recentDownload.downloadUrl}
                  download={recentDownload.filename}
                  className="text-[#4A237A] underline hover:text-[#3A1B61] whitespace-nowrap font-medium"
                >
                  Save again
                </a>
                <button
                  type="button"
                  onClick={() => setRecentDownload(null)}
                  aria-label="Dismiss download notice"
                  className="p-0.5 rounded hover:bg-[#E2DAF0] text-[#655B75]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {transferNotice && !pendingChooser && (
              <div className="flex items-center gap-2 text-[#4A237A]">
                <span className="font-medium">{transferNotice}</span>
                <button
                  type="button"
                  onClick={() => setTransferNotice(null)}
                  aria-label="Dismiss transfer notice"
                  className="p-0.5 rounded hover:bg-[#E2DAF0] text-[#655B75]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Interactive Screencast Canvas (Zero <iframe> tags) */}
      <div
        ref={containerRef}
        className="flex-1 min-h-0 relative flex items-center justify-center bg-[#FFFFFF] overflow-hidden"
      >
        {(status === 'starting' || status === 'connecting') && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#F9F7FC]/95 p-8 text-center space-y-3">
            <div className="w-10 h-10 rounded-full border-2 border-[#D7CCE9] border-t-[#4A237A] animate-spin" />
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-[#1E1926]">
                Starting Puppeteer Live VM…
              </h2>
              <p className="text-xs text-[#655B75] max-w-sm">
                Booting a real interactive Chromium session so buttons, forms, double-click, right-click, and media work smoothly.
              </p>
            </div>
          </div>
        )}

        {status === 'error' && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#F9F7FC] p-8">
            <div className="max-w-md w-full rounded-3xl border border-[#DFD8EB] bg-white p-8 text-center space-y-4">
              <WifiOff className="w-8 h-8 mx-auto text-[#7A56B8]" />
              <h2 className="font-display text-lg font-semibold text-[#2E223D]">
                Live VM unavailable right now
              </h2>
              <p className="text-sm text-[#655B75] leading-relaxed">
                {errorMessage || 'Could not maintain the interactive Chromium VM connection.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => void startSession(url)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4A237A] hover:bg-[#3A1B61] text-white text-xs font-medium"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Reconnect VM</span>
                </button>
                {onFallbackToMirror && (
                  <button
                    type="button"
                    onClick={onFallbackToMirror}
                    className="px-4 py-2 rounded-xl border border-[#DED7EA] bg-white hover:bg-[#F2EEF8] text-[#2E223D] text-xs font-medium"
                  >
                    Back to Site Mirror
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <canvas
          ref={canvasRef}
          tabIndex={0}
          aria-label={`Interactive Live VM view of ${url}`}
          onFocus={() => setCanvasFocused(true)}
          onBlur={() => setCanvasFocused(false)}
          onMouseMove={handleMouseMove}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onDoubleClick={handleDoubleClick}
          onContextMenu={handleContextMenu}
          onWheel={handleWheel}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onPaste={handlePaste}
          className={`w-full h-full object-contain outline-none cursor-default select-none ${
            canvasFocused ? 'ring-2 ring-inset ring-[#7A56B8]/40' : ''
          }`}
        />
      </div>
    </div>
  );
};
