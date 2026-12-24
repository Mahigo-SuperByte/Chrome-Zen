export type BuiltInRoute =
  | 'zen://newtab'
  | 'zen://archive'
  | 'zen://library'
  | 'zen://journal'
  | 'zen://philosophy'
  | 'zen://meditation'
  | 'zen://offline'
  | 'zen://feed'
  | 'zen://settings';

export interface Tab {
  id: string;
  url: string;
  title: string;
  createdAt: number;
  lastActive: number;
  history: string[];
  historyIndex: number;
  isArchived?: boolean;
  readerMode?: boolean;
  hasMediaPlaying?: boolean;
}

export interface AudioTrack {
  id: 'rain' | 'singing_bowl' | 'brown_noise';
  name: string;
  subtitle: string;
  volume: number;
  isPlaying: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  timestamp: number;
  read: boolean;
  type: 'reflection' | 'sunset' | 'break' | 'archive' | 'offline';
}

export interface JournalEntry {
  id: string;
  date: string;
  intention: string;
  gratitude: string;
  mood: 'calm' | 'focused' | 'reflective' | 'serene';
}

export interface SearchResultItem {
  id: string;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  source: 'web' | 'local';
  content?: string;
  imageUrl?: string;
}

export interface SearchImageItem {
  id: string;
  title: string;
  thumbnailUrl: string;
  imageUrl: string;
  sourceUrl: string;
  sourceName: string;
  width?: number;
  height?: number;
}

export interface SearchResponsePayload {
  query: string;
  summary: string;
  results: SearchResultItem[];
  images?: SearchImageItem[];
  source: 'web' | 'local-fallback';
  notice?: string;
}

export interface RenderedBlock {
  type: 'heading' | 'paragraph' | 'quote' | 'list' | 'link';
  level?: number;
  text: string;
  items?: string[];
  href?: string;
}

export interface RenderedPage {
  url: string;
  title: string;
  byline?: string;
  description?: string;
  siteName?: string;
  wordCount: number;
  readingMinutes: number;
  strippedStats: {
    scriptsRemoved: number;
    mediaBlocked: number;
    overlaysRemoved: number;
    adsRemoved: number;
  };
  blocks: RenderedBlock[];
  links: Array<{ text: string; href: string }>;
  fetchedAt: number;
  isOfflineSnapshot?: boolean;
}

export interface OfflineSnapshot extends RenderedPage {
  id: string;
  savedAt: number;
}

export interface MirrorManifestPage {
  originalUrl: string;
  localPath: string;
  title: string;
}

export interface OfflineMirror {
  id: string;
  rootUrl: string;
  title: string;
  siteName: string;
  entryPath: string;
  depth: number;
  pageCount: number;
  assetCount: number;
  cssCount?: number;
  jsCount?: number;
  fontCount?: number;
  imageCount?: number;
  cssFiles?: string[];
  scriptFiles?: string[];
  totalBytes: number;
  zipBytes: number;
  createdAt: number;
  pages: MirrorManifestPage[];
  source: 'mirror' | 'imported-zip';
}

export interface BookmarkItem {
  id: string;
  url: string;
  title: string;
  addedAt: number;
}

export interface FrictionSettings {
  enabled: boolean;
  cooldownSeconds: number;
  domains: string[];
}

export interface FeedPost {
  id: string;
  author: string;
  handle: string;
  topic: string;
  postedAt: string;
  title: string;
  body: string;
  readTime: string;
  url?: string;
}
