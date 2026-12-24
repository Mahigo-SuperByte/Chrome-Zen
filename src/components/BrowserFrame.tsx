import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  Plus,
  X,
  Star,
  Droplet,
  AudioLines,
  Leaf,
  MoreVertical,
  Info,
  Archive,
  BookOpen,
  Download,
  Newspaper,
  Settings,
} from 'lucide-react';
import type {
  AudioTrack,
  BookmarkItem,
  FrictionSettings,
  NotificationItem,
  OfflineMirror,
  OfflineSnapshot,
  RenderedPage,
  Tab,
} from '../types';
import { STARTER_OFFLINE_SNAPSHOTS } from '../data/zenContent';
import {
  DEFAULT_FRICTION_DOMAINS,
  MAX_SANCTUARY_TABS,
  classifyInput,
  deriveTabTitle,
  enforceTabSanctuary,
  getSearchQueryFromUrl,
  matchesFrictionDomain,
  pushTabHistory,
  stepTabHistory,
} from '../utils/browserLogic';
import { soundManager } from '../utils/audio';
import { Logo } from './Logo';
import { NewTabPage } from './NewTabPage';
import { JournalPage } from './BuiltInPages/JournalPage';
import { PhilosophyPage } from './BuiltInPages/PhilosophyPage';
import { LibraryPage } from './BuiltInPages/LibraryPage';
import { MeditationPage } from './BuiltInPages/MeditationPage';
import { SearchView } from './BuiltInPages/SearchView';
import { ArchivePage } from './BuiltInPages/ArchivePage';
import { OfflineLibraryPage } from './BuiltInPages/OfflineLibraryPage';
import { WebRendererView } from './BuiltInPages/WebRendererView';
import { FeedPage } from './BuiltInPages/FeedPage';
import { SettingsPage } from './BuiltInPages/SettingsPage';
import { SunsetReader } from './SunsetReader';
import { FrictionModal } from './FrictionModal';
import { AmbientMixerModal } from './AmbientMixerModal';
import { PebbleNotificationsModal } from './PebbleNotificationsModal';

const STORAGE_KEYS = {
  tabs: 'chrome-zen-tabs-v2',
  archive: 'chrome-zen-archive-v2',
  offline: 'chrome-zen-offline-v2',
  bookmarks: 'chrome-zen-bookmarks-v2',
  friction: 'chrome-zen-friction-v2',
  notifications: 'chrome-zen-notifications-v2',
};

function createInitialTab(id: string, url: string, offsetMs: number): Tab {
  const ts = Date.now() - offsetMs;
  return {
    id,
    url,
    title: deriveTabTitle(url),
    createdAt: ts,
    lastActive: ts,
    history: [url],
    historyIndex: 0,
  };
}

const DEFAULT_TABS: Tab[] = [
  createInitialTab('tab-archive', 'zen://archive', 2000),
  createInitialTab('tab-library', 'zen://library', 1000),
  createInitialTab('tab-new', 'zen://newtab', 0),
];

const DEFAULT_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'notif-1',
    title: 'Mindful browsing active',
    message: 'Active tabs are capped at five. Older tabs settle calmly into your Quiet Archive.',
    timestamp: Date.now() - 1800000,
    read: false,
    type: 'reflection',
  },
  {
    id: 'notif-2',
    title: 'Evening sunset reader ready',
    message: 'Select the leaf icon in the toolbar anytime to read on a warm dusk canvas.',
    timestamp: Date.now() - 5400000,
    read: false,
    type: 'sunset',
  },
];

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface ReaderOverlayState {
  title: string;
  subtitle?: string;
  content?: string;
  page?: RenderedPage;
}

export const BrowserFrame: React.FC = () => {
  const [tabs, setTabs] = useState<Tab[]>(() => {
    const saved = readJson<Tab[]>(STORAGE_KEYS.tabs, DEFAULT_TABS);
    return Array.isArray(saved) && saved.length > 0 ? saved.slice(0, MAX_SANCTUARY_TABS) : DEFAULT_TABS;
  });

  const [activeTabId, setActiveTabId] = useState<string>(() => {
    const saved = readJson<Tab[]>(STORAGE_KEYS.tabs, DEFAULT_TABS);
    const list = Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_TABS;
    return list[list.length - 1].id;
  });

  const [archivedTabs, setArchivedTabs] = useState<Tab[]>(() =>
    readJson<Tab[]>(STORAGE_KEYS.archive, [])
  );

  const [offlineSnapshots, setOfflineSnapshots] = useState<OfflineSnapshot[]>(() => {
    const saved = readJson<OfflineSnapshot[]>(STORAGE_KEYS.offline, STARTER_OFFLINE_SNAPSHOTS);
    return Array.isArray(saved) ? saved : STARTER_OFFLINE_SNAPSHOTS;
  });

  const [mirrors, setMirrors] = useState<OfflineMirror[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() =>
    readJson<BookmarkItem[]>(STORAGE_KEYS.bookmarks, [])
  );

  const [frictionSettings, setFrictionSettings] = useState<FrictionSettings>(() =>
    readJson<FrictionSettings>(STORAGE_KEYS.friction, {
      enabled: true,
      cooldownSeconds: 5,
      domains: DEFAULT_FRICTION_DOMAINS,
    })
  );

  const [notifications, setNotifications] = useState<NotificationItem[]>(() =>
    readJson<NotificationItem[]>(STORAGE_KEYS.notifications, DEFAULT_NOTIFICATIONS)
  );

  // Ambient Soundscape state (local Web Audio synthesizer)
  const [tracks, setTracks] = useState<AudioTrack[]>([
    { id: 'rain', name: 'Soft Rain', subtitle: 'Filtered rainfall texture', volume: 0.65, isPlaying: false },
    { id: 'singing_bowl', name: 'Singing Bowls', subtitle: 'Warm harmonic resonance', volume: 0.5, isPlaying: false },
    { id: 'brown_noise', name: 'Brown Noise', subtitle: 'Low calm waterfall mask', volume: 0.55, isPlaying: false },
  ]);
  const [masterVolume, setMasterVolume] = useState(0.65);
  const [tabMediaActiveCount, setTabMediaActiveCount] = useState(0);
  const [tabMediaSimulated, setTabMediaSimulated] = useState(false);
  const [vmMediaPlaying, setVmMediaPlaying] = useState(false);

  // UI overlays & modals
  const [isAudioOpen, setIsAudioOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [readerState, setReaderState] = useState<ReaderOverlayState | null>(null);
  const [frictionPrompt, setFrictionPrompt] = useState<{ domain: string; targetUrl: string } | null>(null);
  const [passedDomains, setPassedDomains] = useState<Record<string, number>>({});
  const [quietToast, setQuietToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const [urlInput, setUrlInput] = useState(activeTab?.url ?? 'zen://newtab');

  // Load persisted wget-style ZIP mirrors from the server on mount
  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/mirrors');
        if (!res.ok) return;
        const data = (await res.json()) as { mirrors?: OfflineMirror[] };
        if (Array.isArray(data.mirrors)) {
          setMirrors(data.mirrors);
        }
      } catch {
        // ignore offline startup error
      }
    })();
  }, []);

  // Persist user data locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.tabs, JSON.stringify(tabs));
    } catch {
      // ignore quota
    }
  }, [tabs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.archive, JSON.stringify(archivedTabs));
    } catch {
      // ignore quota
    }
  }, [archivedTabs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.offline, JSON.stringify(offlineSnapshots));
    } catch {
      // ignore quota
    }
  }, [offlineSnapshots]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(bookmarks));
    } catch {
      // ignore quota
    }
  }, [bookmarks]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.friction, JSON.stringify(frictionSettings));
    } catch {
      // ignore quota
    }
  }, [frictionSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.notifications, JSON.stringify(notifications));
    } catch {
      // ignore quota
    }
  }, [notifications]);

  // Keep omnibox synced with active tab
  useEffect(() => {
    if (activeTab) {
      setUrlInput(activeTab.url);
    }
  }, [activeTab?.id, activeTab?.url]);

  // Close overflow menu on outside click
  useEffect(() => {
    if (!isMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [isMenuOpen]);

  // Global capture listener for tab audio/video playback to auto-fade ambient soundscapes
  useEffect(() => {
    const onPlay = (e: Event) => {
      const target = e.target;
      if (target instanceof HTMLMediaElement) {
        setTabMediaActiveCount((c) => c + 1);
      }
    };
    const onStop = (e: Event) => {
      const target = e.target;
      if (target instanceof HTMLMediaElement) {
        setTabMediaActiveCount((c) => Math.max(0, c - 1));
      }
    };
    document.addEventListener('play', onPlay, true);
    document.addEventListener('pause', onStop, true);
    document.addEventListener('ended', onStop, true);
    return () => {
      document.removeEventListener('play', onPlay, true);
      document.removeEventListener('pause', onStop, true);
      document.removeEventListener('ended', onStop, true);
      soundManager.stopAll();
    };
  }, []);

  const isAudioDucked = tabMediaActiveCount > 0 || tabMediaSimulated || vmMediaPlaying;
  useEffect(() => {
    soundManager.setDucked(isAudioDucked);
  }, [isAudioDucked]);

  const showQuietToast = useCallback((message: string) => {
    setQuietToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setQuietToast(null), 3200);
  }, []);

  const pushPebbleNotification = useCallback(
    (title: string, message: string, type: NotificationItem['type']) => {
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}`,
          title,
          message,
          timestamp: Date.now(),
          read: false,
          type,
        },
        ...prev.slice(0, 19),
      ]);
    },
    []
  );

  const executeNavigation = useCallback(
    (url: string) => {
      setTabs((prev) =>
        prev.map((tab) => (tab.id === activeTabId ? pushTabHistory(tab, url) : tab))
      );
      setReaderState(null);
      setIsMenuOpen(false);
    },
    [activeTabId]
  );

  const handleNavigate = useCallback(
    (rawInput: string) => {
      const targetUrl = classifyInput(rawInput);

      if (frictionSettings.enabled) {
        const matched = matchesFrictionDomain(targetUrl, frictionSettings.domains);
        if (matched) {
          const passedAt = passedDomains[matched] ?? 0;
          // Allow 10-minute intentional pass once the user completes the breathing pause
          if (Date.now() - passedAt > 10 * 60 * 1000) {
            setFrictionPrompt({ domain: matched, targetUrl });
            return;
          }
        }
      }

      executeNavigation(targetUrl);
    },
    [frictionSettings, passedDomains, executeNavigation]
  );

  const handleHistoryStep = (delta: -1 | 1) => {
    setTabs((prev) =>
      prev.map((tab) => (tab.id === activeTabId ? stepTabHistory(tab, delta) : tab))
    );
    setReaderState(null);
  };

  const addNewTab = (initialUrl = 'zen://newtab') => {
    const newTab: Tab = {
      id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      url: initialUrl,
      title: deriveTabTitle(initialUrl),
      createdAt: Date.now(),
      lastActive: Date.now(),
      history: [initialUrl],
      historyIndex: 0,
    };

    const { nextTabs, archivedTab } = enforceTabSanctuary(
      tabs,
      newTab,
      activeTabId,
      MAX_SANCTUARY_TABS
    );
    setTabs(nextTabs);
    setActiveTabId(newTab.id);
    setReaderState(null);

    if (archivedTab) {
      setArchivedTabs((prev) => [archivedTab, ...prev.filter((a) => a.id !== archivedTab.id)]);
      showQuietToast(`"${archivedTab.title}" moved to Quiet Archive`);
      pushPebbleNotification(
        'Tab moved to Quiet Archive',
        `To preserve the five-tab sanctuary, "${archivedTab.title}" was quietly archived.`,
        'archive'
      );
    }
  };

  const closeTab = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const targetTab = tabs.find((t) => t.id === id);

    if (tabs.length === 1) {
      const fresh = createInitialTab(`tab-${Date.now()}`, 'zen://newtab', 0);
      setTabs([fresh]);
      setActiveTabId(fresh.id);
      setReaderState(null);
      if (targetTab && targetTab.url !== 'zen://newtab') {
        setArchivedTabs((prev) => [{ ...targetTab, isArchived: true }, ...prev]);
      }
      return;
    }

    const idx = tabs.findIndex((t) => t.id === id);
    const nextTabs = tabs.filter((t) => t.id !== id);
    setTabs(nextTabs);

    if (targetTab && targetTab.url !== 'zen://newtab') {
      setArchivedTabs((prev) => [
        { ...targetTab, isArchived: true },
        ...prev.filter((a) => a.id !== targetTab.id),
      ]);
      showQuietToast(`"${targetTab.title}" archived`);
    }

    if (activeTabId === id) {
      const fallbackTab = nextTabs[Math.max(0, idx - 1)] ?? nextTabs[0];
      setActiveTabId(fallbackTab.id);
      setReaderState(null);
    }
  };

  const restoreArchivedTab = (archived: Tab) => {
    const restored: Tab = {
      ...archived,
      isArchived: false,
      lastActive: Date.now(),
      history: archived.history?.length ? archived.history : [archived.url],
      historyIndex: archived.history?.length ? archived.historyIndex : 0,
    };
    const { nextTabs, archivedTab: displaced } = enforceTabSanctuary(
      tabs,
      restored,
      activeTabId,
      MAX_SANCTUARY_TABS
    );
    setTabs(nextTabs);
    setActiveTabId(restored.id);
    setArchivedTabs((prev) => {
      const withoutRestored = prev.filter((a) => a.id !== archived.id);
      return displaced ? [displaced, ...withoutRestored] : withoutRestored;
    });
    setReaderState(null);
    showQuietToast(`Restored "${restored.title}"`);
  };

  const saveOfflineSnapshot = (page: RenderedPage) => {
    const existing = offlineSnapshots.find((s) => s.url === page.url);
    if (existing) {
      setOfflineSnapshots((prev) => prev.filter((s) => s.url !== page.url));
      showQuietToast('Removed from Offline Library');
      return;
    }
    const snapshot: OfflineSnapshot = {
      ...page,
      id: `snap-${Date.now()}`,
      savedAt: Date.now(),
      isOfflineSnapshot: true,
    };
    setOfflineSnapshots((prev) => [snapshot, ...prev]);
    showQuietToast('Saved for offline reading');
    pushPebbleNotification(
      'Saved for offline viewing',
      `"${page.title}" is now stored locally in your Offline Library.`,
      'offline'
    );
  };

  const handleMirrorCreated = useCallback(
    (created: OfflineMirror, replacedId?: string) => {
      setMirrors((prev) => [
        created,
        ...prev.filter((m) => m.id !== created.id && m.id !== replacedId),
      ]);
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === activeTabId ? { ...tab, title: created.title.slice(0, 40) } : tab
        )
      );
      showQuietToast(
        replacedId ? `Refreshed "${created.siteName}" live copy` : `Mirrored "${created.siteName}" to ZIP`
      );
    },
    [activeTabId, showQuietToast]
  );

  const handleDeleteMirror = async (id: string) => {
    setMirrors((prev) => prev.filter((m) => m.id !== id));
    try {
      await fetch(`/api/mirror/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      // ignore
    }
    showQuietToast('ZIP mirror deleted');
  };

  const handleImportZip = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const res = await fetch('/api/mirror/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/zip',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: buffer,
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not import that ZIP archive.');
    }
    const created = data as OfflineMirror;
    setMirrors((prev) => [created, ...prev.filter((m) => m.id !== created.id)]);
    executeNavigation(`zen://mirror/${created.id}`);
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTabId ? { ...tab, title: created.title.slice(0, 40) } : tab
      )
    );
    showQuietToast(`Opened "${created.title}" from ZIP`);
  };

  const isCurrentBookmarked = bookmarks.some((b) => b.url === activeTab.url);
  const toggleBookmark = () => {
    if (isCurrentBookmarked) {
      setBookmarks((prev) => prev.filter((b) => b.url !== activeTab.url));
      showQuietToast('Bookmark removed');
    } else {
      setBookmarks((prev) => [
        { id: `bm-${Date.now()}`, url: activeTab.url, title: activeTab.title, addedAt: Date.now() },
        ...prev,
      ]);
      showQuietToast('Bookmarked quietly');
    }
  };

  const handleToggleTrack = (id: AudioTrack['id']) => {
    setTracks((prev) =>
      prev.map((track) => {
        if (track.id !== id) return track;
        const nextPlaying = !track.isPlaying;
        soundManager.toggleTrack(id, nextPlaying, track.volume);
        return { ...track, isPlaying: nextPlaying };
      })
    );
  };

  const handleTrackVolume = (id: AudioTrack['id'], volume: number) => {
    soundManager.updateTrackVolume(id, volume);
    setTracks((prev) => prev.map((t) => (t.id === id ? { ...t, volume } : t)));
  };

  const handleMasterVolume = (volume: number) => {
    setMasterVolume(volume);
    soundManager.setMasterVolume(volume);
  };

  const anySoundPlaying = tracks.some((t) => t.isPlaying);
  const rainTrack = tracks.find((t) => t.id === 'rain');
  const activeSoundLabel =
    tracks.find((t) => t.isPlaying)?.name ?? 'Soft Rain';

  const unreadNotifsCount = notifications.filter((n) => !n.read).length;
  const canGoBack = activeTab.historyIndex > 0;
  const canGoForward = activeTab.historyIndex < activeTab.history.length - 1;

  const currentOfflineMatch = offlineSnapshots.find((s) => s.url === activeTab.url);

  const openReaderToggle = () => {
    if (readerState) {
      setReaderState(null);
      return;
    }
    if (currentOfflineMatch) {
      setReaderState({ title: currentOfflineMatch.title, page: currentOfflineMatch });
      return;
    }
    setReaderState({
      title: activeTab.title,
      subtitle: activeTab.url,
      content: `You are viewing ${activeTab.title} in Sunset Reader Mode.\n\nAutoplay videos, pop-ups, and sidebar clutter are stripped away so text rests cleanly on a warm dusk canvas. Open any article from the Reading Room, Quiet Feed, or any public website URL to read and save it offline.`,
    });
  };

  const renderViewport = () => {
    if (readerState) {
      const saved = readerState.page
        ? offlineSnapshots.some((s) => s.url === readerState.page?.url)
        : false;
      return (
        <SunsetReader
          title={readerState.title}
          subtitle={readerState.subtitle}
          content={readerState.content}
          page={readerState.page}
          isSavedOffline={saved}
          onSaveOffline={readerState.page ? () => saveOfflineSnapshot(readerState.page!) : undefined}
          onOpenLink={(linkUrl) => handleNavigate(linkUrl)}
          onClose={() => setReaderState(null)}
        />
      );
    }

    const url = activeTab.url;
    if (url === 'zen://newtab') {
      return (
        <NewTabPage
          onNavigate={handleNavigate}
          onOpenAudioMixer={() => setIsAudioOpen(true)}
          isRainPlaying={Boolean(rainTrack?.isPlaying || anySoundPlaying)}
          isAudioDucked={isAudioDucked}
          onToggleRain={() => handleToggleTrack('rain')}
          activeSoundLabel={activeSoundLabel}
          openTabsCount={tabs.length}
        />
      );
    }

    if (url === 'zen://archive') {
      return (
        <ArchivePage
          archivedTabs={archivedTabs}
          onRestoreTab={restoreArchivedTab}
          onDeleteArchivedTab={(id) => setArchivedTabs((prev) => prev.filter((a) => a.id !== id))}
          onClearArchive={() => setArchivedTabs([])}
        />
      );
    }

    if (url === 'zen://journal') return <JournalPage />;

    if (url === 'zen://philosophy') {
      return (
        <PhilosophyPage
          onOpenReader={(title, content, subtitle) => setReaderState({ title, content, subtitle })}
        />
      );
    }

    if (url === 'zen://library') {
      return (
        <LibraryPage
          onOpenArticle={(title, content, subtitle) => setReaderState({ title, content, subtitle })}
          onNavigate={handleNavigate}
        />
      );
    }

    if (url === 'zen://meditation') return <MeditationPage />;

    if (url === 'zen://feed') {
      return (
        <FeedPage
          onOpenReader={(title, content, subtitle) => setReaderState({ title, content, subtitle })}
          onNavigate={handleNavigate}
        />
      );
    }

    if (url === 'zen://offline') {
      return (
        <OfflineLibraryPage
          mirrors={mirrors}
          snapshots={offlineSnapshots}
          onOpenMirror={(m) => {
            executeNavigation(`zen://mirror/${m.id}`);
            setTabs((prev) =>
              prev.map((t) => (t.id === activeTabId ? { ...t, title: m.title.slice(0, 40) } : t))
            );
          }}
          onDeleteMirror={(id) => void handleDeleteMirror(id)}
          onImportZip={handleImportZip}
          onOpenSnapshot={(snap) => setReaderState({ title: snap.title, page: snap })}
          onDeleteSnapshot={(id) => setOfflineSnapshots((prev) => prev.filter((s) => s.id !== id))}
          onFetchUrl={(target) => handleNavigate(target)}
        />
      );
    }

    if (url === 'zen://settings') {
      return (
        <SettingsPage
          frictionSettings={frictionSettings}
          onUpdateFriction={setFrictionSettings}
          onOpenOfflineLibrary={() => executeNavigation('zen://offline')}
          onOpenFeed={() => executeNavigation('zen://feed')}
        />
      );
    }

    if (url.startsWith('zen://search')) {
      return (
        <SearchView
          query={getSearchQueryFromUrl(url)}
          offlineSnapshots={offlineSnapshots}
          onNavigate={handleNavigate}
          onOpenReader={(title, content, subtitle) => setReaderState({ title, content, subtitle })}
        />
      );
    }

    const normalizeForMatch = (raw: string) => {
      try {
        const parsed = new URL(raw);
        return `${parsed.protocol}//${parsed.hostname.replace(/^www\./, '').toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}${parsed.search}`;
      } catch {
        return raw.replace(/\/+$/, '').toLowerCase();
      }
    };

    const existingMirror = url.startsWith('zen://mirror/')
      ? mirrors.find((m) => m.id === url.slice('zen://mirror/'.length))
      : mirrors.find((m) => normalizeForMatch(m.rootUrl) === normalizeForMatch(url));

    return (
      <WebRendererView
        url={url}
        offlineSnapshot={currentOfflineMatch}
        existingMirror={existingMirror}
        isSavedOffline={Boolean(currentOfflineMatch)}
        onSaveOffline={saveOfflineSnapshot}
        onMirrorCreated={handleMirrorCreated}
        onOpenSunsetReader={(page) => setReaderState({ title: page.title, page })}
        onNavigate={handleNavigate}
        onVmLocationChange={(nextUrl, nextTitle) => {
          setUrlInput(nextUrl);
          setTabs((prev) =>
            prev.map((tab) =>
              tab.id === activeTabId
                ? { ...tab, title: (nextTitle || deriveTabTitle(nextUrl)).slice(0, 42) }
                : tab
            )
          );
        }}
        onVmMediaChange={setVmMediaPlaying}
        onReloadKey={reloadKey}
      />
    );
  };

  return (
    <div className="h-screen w-screen bg-[#F9F7FC] flex flex-col overflow-hidden relative">
      {/* Frosted Lavender Tab Bar */}
      <header className="bg-[#EAE5F3]/95 backdrop-blur-md pt-2 px-3 flex items-end gap-2 select-none shrink-0">

          {/* Sanctuary Tabs (max 5) */}
          <div
            role="tablist"
            aria-label="Open browser tabs"
            className="flex-1 flex items-end gap-1 overflow-x-auto scrollbar-none min-w-0"
          >
            {tabs.map((tab, idx) => {
              const isActive = tab.id === activeTab.id;
              return (
                <div
                  key={tab.id}
                  role="tab"
                  aria-selected={isActive}
                  tabIndex={0}
                  onClick={() => {
                    setActiveTabId(tab.id);
                    setReaderState(null);
                    setTabs((prev) =>
                      prev.map((t) => (t.id === tab.id ? { ...t, lastActive: Date.now() } : t))
                    );
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveTabId(tab.id);
                      setReaderState(null);
                    }
                  }}
                  className={`group flex items-center gap-1.5 sm:gap-2 h-[38px] px-2.5 sm:px-3.5 rounded-t-[12px] cursor-pointer transition-colors min-w-[104px] sm:min-w-[110px] max-w-[215px] flex-1 shrink-0 ${
                    isActive
                      ? 'bg-[#FFFFFF] text-[#1E1926]'
                      : 'bg-transparent hover:bg-white/45 text-[#544B63]'
                  } ${!isActive && idx > 0 && tabs[idx - 1].id !== activeTab.id ? 'border-l border-[#D6CEE3]' : ''}`}
                >
                  {tab.url === 'zen://archive' ? (
                    <Archive className="w-3.5 h-3.5 text-[#5C536B] shrink-0" aria-hidden="true" />
                  ) : tab.url === 'zen://library' ? (
                    <BookOpen className="w-3.5 h-3.5 text-[#5C536B] shrink-0" aria-hidden="true" />
                  ) : tab.url === 'zen://offline' ? (
                    <Download className="w-3.5 h-3.5 text-[#5C536B] shrink-0" aria-hidden="true" />
                  ) : (
                    <Logo size={16} />
                  )}

                  <span className="text-[12px] sm:text-[12.5px] font-medium truncate flex-1">{tab.title}</span>

                  {/* Subtle static gray-violet pebble dot on active tab */}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="hidden sm:inline-block w-2 h-2 rounded-full bg-[#A29AB0] shrink-0"
                    />
                  )}

                  <button
                    type="button"
                    onClick={(e) => closeTab(tab.id, e)}
                    aria-label={`Close ${tab.title}`}
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[#7D748E] hover:bg-[#EAE5F3] hover:text-[#2E223D] transition-colors shrink-0 ${
                      isActive ? 'opacity-70 hover:opacity-100' : 'opacity-60 group-hover:opacity-100'
                    }`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => addNewTab('zen://newtab')}
              aria-label={`New tab (${tabs.length} of ${MAX_SANCTUARY_TABS} open)`}
              title={`New tab (${tabs.length}/${MAX_SANCTUARY_TABS} sanctuary limit)`}
              className="mb-1.5 ml-1 w-7 h-7 rounded-full hover:bg-white/55 flex items-center justify-center text-[#4E465E] transition-colors shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Address & Utility Toolbar */}
        <div className="bg-[#FFFFFF] border-b border-[#E8E2F2] px-3 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-start gap-2 shrink-0">
          {/* History Controls */}
          <div className="flex items-center gap-0.5 shrink-0 order-1">
            <button
              type="button"
              onClick={() => handleHistoryStep(-1)}
              disabled={!canGoBack}
              aria-label="Go back"
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#5B5368] hover:bg-[#F2EEF8] disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleHistoryStep(1)}
              disabled={!canGoForward}
              aria-label="Go forward"
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#5B5368] hover:bg-[#F2EEF8] disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              aria-label="Reload page"
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#5B5368] hover:bg-[#F2EEF8] transition-colors"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Rounded Omnibox */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleNavigate(urlInput);
            }}
            className="order-3 sm:order-2 basis-full sm:basis-auto sm:flex-1 min-w-0 flex items-center gap-2 h-9 rounded-full bg-[#F3F0F7] border border-transparent focus-within:bg-white focus-within:border-[#B49FD8] px-3.5 transition-colors"
          >
            <Info className="w-3.5 h-3.5 text-[#756C85] shrink-0" aria-hidden="true" />
            <label htmlFor="zen-omnibox" className="sr-only">
              Address bar or search query
            </label>
            <input
              id="zen-omnibox"
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              className="w-full min-w-0 bg-transparent text-[13px] text-[#2E223D] font-mono-url focus:outline-none truncate"
            />
            <button
              type="button"
              onClick={toggleBookmark}
              aria-label={isCurrentBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
              aria-pressed={isCurrentBookmarked}
              className="p-1 rounded-full hover:bg-[#E7E0F3] text-[#655B75] transition-colors shrink-0"
            >
              <Star
                className={`w-3.5 h-3.5 ${
                  isCurrentBookmarked ? 'fill-[#7A56B8] text-[#7A56B8]' : ''
                }`}
              />
            </button>
          </form>

          {/* Calm Right Extensions */}
          <div className="flex items-center gap-1 shrink-0 relative order-2 sm:order-3">
            {/* Pebble Notifications Droplet */}
            <button
              type="button"
              onClick={() => setIsNotifOpen(true)}
              aria-label={`Pebble notifications (${unreadNotifsCount} unread)`}
              title="Pebble Notifications"
              className="relative w-8 h-8 rounded-full flex items-center justify-center text-[#5E576E] hover:bg-[#F2EEF8] transition-colors"
            >
              <Droplet className="w-4 h-4 fill-[#9289A3] text-[#7D748E]" />
              {unreadNotifsCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#8F86A0] ring-2 ring-white"
                />
              )}
            </button>

            {/* Ambient Soundscapes Waveform */}
            <button
              type="button"
              onClick={() => setIsAudioOpen(true)}
              aria-label="Open ambient soundscapes mixer"
              title="Ambient Soundscapes"
              aria-pressed={anySoundPlaying}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                anySoundPlaying
                  ? 'bg-[#ECE7F6] text-[#4A237A]'
                  : 'text-[#5E576E] hover:bg-[#F2EEF8]'
              }`}
            >
              <AudioLines className="w-4 h-4" />
            </button>

            {/* Sunset Reader Mode Leaf */}
            <button
              type="button"
              onClick={openReaderToggle}
              aria-label="Toggle Sunset Reader Mode"
              title="Sunset Reader Mode"
              aria-pressed={Boolean(readerState)}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                readerState
                  ? 'bg-[#EFE4D6] text-[#6B4A37]'
                  : 'text-[#5F8066] hover:bg-[#F2EEF8]'
              }`}
            >
              <Leaf className="w-4 h-4 fill-[#76987B]/35" />
            </button>

            {/* Profile / Settings Avatar */}
            <button
              type="button"
              onClick={() => executeNavigation('zen://settings')}
              aria-label="Open Sanctuary Settings"
              title="Sanctuary Settings"
              className="hidden sm:flex w-7 h-7 mx-0.5 rounded-full bg-[#4A237A] text-white text-[11px] font-semibold items-center justify-center hover:bg-[#3A1B61] transition-colors"
            >
              Z
            </button>

            {/* More Menu */}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setIsMenuOpen((v) => !v)}
                aria-label="Open Chrome Zen menu"
                aria-expanded={isMenuOpen}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#5E576E] hover:bg-[#F2EEF8] transition-colors"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {isMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-10 z-40 w-56 rounded-2xl bg-white border border-[#DFD8EB] py-1.5 text-sm text-[#2E223D]"
                >
                  {[
                    { label: 'Quiet Archive', url: 'zen://archive', count: archivedTabs.length, Icon: Archive },
                    { label: 'Offline Library', url: 'zen://offline', count: offlineSnapshots.length, Icon: Download },
                    { label: 'Quiet Feed', url: 'zen://feed', Icon: Newspaper },
                    { label: 'Reading Room', url: 'zen://library', Icon: BookOpen },
                    { label: 'Sanctuary Settings', url: 'zen://settings', Icon: Settings },
                  ].map(({ label, url, count, Icon }) => (
                    <button
                      key={url}
                      role="menuitem"
                      type="button"
                      onClick={() => executeNavigation(url)}
                      className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-[#F4F0FA] transition-colors text-left"
                    >
                      <span className="flex items-center gap-2.5 text-[13px]">
                        <Icon className="w-4 h-4 text-[#7A56B8]" />
                        <span>{label}</span>
                      </span>
                      {typeof count === 'number' && (
                        <span className="text-[11px] text-[#7D748E] tabular-nums">{count}</span>
                      )}
                    </button>
                  ))}

                  {bookmarks.length > 0 && (
                    <>
                      <div className="my-1.5 border-t border-[#ECE7F6]" />
                      <div className="px-3.5 py-1 text-[11px] text-[#7D748E]">Bookmarks</div>
                      {bookmarks.slice(0, 4).map((bm) => (
                        <button
                          key={bm.id}
                          role="menuitem"
                          type="button"
                          onClick={() => handleNavigate(bm.url)}
                          className="w-full px-3.5 py-1.5 text-left text-[12.5px] text-[#4E465E] hover:bg-[#F4F0FA] truncate"
                        >
                          {bm.title}
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Main Viewport */}
        <main className="flex-1 overflow-y-auto bg-[#F9F7FC]">{renderViewport()}</main>

        {/* Quiet Non-Urgent Inline Notice */}
        {quietToast && (
          <div
            role="status"
            aria-live="polite"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-[#2E223D] text-[#F9F7FC] text-xs font-medium whitespace-nowrap pointer-events-none"
          >
            {quietToast}
          </div>
        )}

      {/* Intentional Friction Breathing Prompt */}
      {frictionPrompt && (
        <FrictionModal
          domain={frictionPrompt.domain}
          seconds={frictionSettings.cooldownSeconds}
          onProceed={() => {
            const { domain, targetUrl } = frictionPrompt;
            setPassedDomains((prev) => ({ ...prev, [domain]: Date.now() }));
            setFrictionPrompt(null);
            executeNavigation(targetUrl);
          }}
          onCancel={() => setFrictionPrompt(null)}
        />
      )}

      {/* Ambient Soundscapes Mixer */}
      <AmbientMixerModal
        isOpen={isAudioOpen}
        onClose={() => setIsAudioOpen(false)}
        tracks={tracks}
        masterVolume={masterVolume}
        isDucked={isAudioDucked}
        tabMediaSimulated={tabMediaSimulated}
        onToggleTrack={handleToggleTrack}
        onTrackVolume={handleTrackVolume}
        onMasterVolume={handleMasterVolume}
        onToggleSimulatedMedia={() => setTabMediaSimulated((v) => !v)}
      />

      {/* Pebble Notifications */}
      <PebbleNotificationsModal
        isOpen={isNotifOpen}
        onClose={() => setIsNotifOpen(false)}
        notifications={notifications}
        onMarkAllRead={() => setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))}
      />
    </div>
  );
};
