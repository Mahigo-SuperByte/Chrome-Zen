import type { FeedPost, OfflineSnapshot } from '../types';

export interface LibraryArticle {
  id: string;
  title: string;
  author: string;
  readTime: string;
  category: string;
  summary: string;
  url: string;
  content: string;
}

export const LIBRARY_ARTICLES: LibraryArticle[] = [
  {
    id: 'deep-work-calm',
    title: 'The Architecture of Calm Computing',
    author: 'Elena Lindqvist',
    readTime: '6 min read',
    category: 'Design',
    url: 'https://calmtech.com/principles',
    summary: 'How removing visual urgency, autoplay noise, and endless feeds restores deep, unhurried thought.',
    content: `Calm technology informs without demanding. It occupies the periphery of our attention when quiet, and moves gracefully to the center only when we consciously invite it.

Modern browsers evolved for a very different goal: maximizing session length through red notification badges, sticky video overlays, and bottomless algorithmic timelines. Every micro-interaction quietly competes for a finite supply of working memory.

When you step into a calm browsing space—with hard pagination, a five-tab ceiling, and a dusk-toned reading canvas—the shift is immediate. You begin reading paragraphs to completion again instead of scanning headlines for the next jolt of urgency.

Practice starting each session with a single question: What do I intend to learn or finish before closing this window?`,
  },
  {
    id: 'mindfulness-connectivity',
    title: 'Five Seconds Before You Click',
    author: 'David Okafor',
    readTime: '4 min read',
    category: 'Mindfulness',
    url: 'zen://library/five-seconds',
    summary: 'Why a brief breathing pause breaks habitual outrage loops and returns agency to your nervous system.',
    content: `Most digital distraction is reflexive, not intentional. Our fingers open a social feed or news tab before the prefrontal cortex even realizes we were bored, anxious, or procrastinating.

A gentle five-second pause transforms that reflex back into a choice. As your shoulders drop on the exhale, the urge often softens on its own. Sometimes you genuinely want to read the news—and when you proceed intentionally, you read with steadier perspective.

Notice what happens when badges stop pulsing red. A quiet, static pebble acknowledges that something is waiting without shouting that you must drop your train of thought right now.`,
  },
  {
    id: 'offline-sanctuaries',
    title: 'Local-First Sanctuaries & Offline Reading',
    author: 'Hana Takahashi',
    readTime: '5 min read',
    category: 'Technology',
    url: 'zen://library/offline-sanctuaries',
    summary: 'Building a personal archive of rendered articles and notes that remain readable anywhere, without trackers.',
    content: `The early web had a quiet permanence: pages were simple documents you could save to a folder, print, or read on a train without a connection.

Saving stripped, clutter-free snapshots locally puts you back in charge of your reading list. You no longer need to keep forty browser tabs open just to avoid losing an essay you care about.

When a tab dissolves into the Quiet Archive—or an article is saved to your Offline Library—your working space stays light while your knowledge stays permanently within reach.`,
  },
  {
    id: 'natural-stopping-points',
    title: 'In Praise of the Last Page',
    author: 'Samuel Brooks',
    readTime: '5 min read',
    category: 'Habits',
    url: 'zen://library/last-page',
    summary: 'Books have chapters and newspapers have back pages. Why discrete pagination is essential for mental rest.',
    content: `Infinite scroll removes the natural stopping cues that humans rely on to regulate consumption. Just like a self-refilling bowl encourages eating long past fullness, a bottomless feed encourages scrolling long past curiosity.

Hard pagination restores the rhythm of finishing something. Reaching the end of Page 1 invites a quiet moment of satisfaction: Did I find what I came for? If yes, close the tab. If not, deliberately turn to Page 2.

That small act of turning a page keeps browsing grounded in time and place.`,
  },
];

export const PHILOSOPHY_ESSAYS = [
  {
    id: 'phil-1',
    title: 'The Art of Noticing: Reclaiming Attention in a Fragmented World',
    author: 'Chrome Zen Editorial',
    readTime: '4 min read',
    excerpt: 'Every notification is an uninvited guest in the sanctuary of your mind. Digital minimalism restores sovereignty over your time.',
    content: `In an era engineered for continuous partial attention, the most radical act is deep, uninterrupted focus. Software often treats human attention as raw material—endless timelines, pulsing alert dots, and outrage loops designed to extend screen time.

Chrome Zen reverses that equation. By introducing intentional friction, hard pagination, and quiet archives, we honor an enduring Stoic insight: "You have power over your mind—not outside events. Realize this, and you will find strength."`,
  },
  {
    id: 'phil-2',
    title: 'Solitude and Silicon: Why Five Tabs Are Enough',
    author: 'Clara Mendoza',
    readTime: '3 min read',
    excerpt: 'Limiting open tabs to five is not a constraint; it is an act of mental clarity. When you stop hoarding unfinished thoughts, your mind breathes again.',
    content: `Psychologists call it the Zeigarnik effect: unfinished tasks tug gently at working memory. Thirty cramped browser tabs act like thirty whispering voices reminding you of articles you meant to read, errands you skipped, and threads you abandoned.

A five-tab sanctuary replaces guilt with quiet curation. Older tabs do not vanish into a void—they rest peacefully inside the searchable Quiet Archive whenever you are truly ready to revisit them.`,
  },
  {
    id: 'phil-3',
    title: 'Soft Light, Slow Type: Designing for Evening Eyes',
    author: 'Kenji Sato',
    readTime: '3 min read',
    excerpt: 'Harsh white glare and rapid motion keep the nervous system on alert long past sunset. Warm dusk tones invite slower comprehension.',
    content: `Typography shapes the emotional tempo of reading. High-contrast flashing banners accelerate skimming, while generous line height, warm dusk paper tones, and restrained margins invite calm, sentence-by-sentence comprehension.

Sunset Reader Mode strips away autoplay media and sidebar clutter so the author's actual ideas stand alone in quiet proportion.`,
  },
];

export const QUIET_FEED_POSTS: FeedPost[] = [
  {
    id: 'fp-1',
    author: 'Maya Patel',
    handle: 'maya.garden',
    topic: 'Slow Web',
    postedAt: '2 hours ago',
    title: 'Returning to personal RSS readers and weekly digests',
    body: 'After moving my reading list to a once-a-week Friday digest, I read half as many links and remember twice as much of what actually mattered.',
    readTime: '2 min',
    url: 'https://calmtech.com',
  },
  {
    id: 'fp-2',
    author: 'Thomas Reid',
    handle: 'treid.notes',
    topic: 'Architecture',
    postedAt: '4 hours ago',
    title: 'What Japanese engawa porches teach us about software transitions',
    body: 'An engawa sits softly between inside and outside—neither room nor street. Intentional friction prompts act like digital porches, letting your eyes adjust before stepping in.',
    readTime: '3 min',
  },
  {
    id: 'fp-3',
    author: 'Sora Kim',
    handle: 'sora.audio',
    topic: 'Acoustic Design',
    postedAt: '6 hours ago',
    title: 'Why brown noise calms tired eyes and restless tabs',
    body: 'Dropping high-frequency hiss by 6 dB per octave creates a soft low waterfall texture that masks office chatter without fatiguing hearing over long reading sessions.',
    readTime: '2 min',
  },
  {
    id: 'fp-4',
    author: 'Daniel Green',
    handle: 'dgreen.press',
    topic: 'Typography',
    postedAt: '9 hours ago',
    title: 'The comfortable 65-character reading measure',
    body: 'When lines stretch across a full 1440px monitor, your eyes lose track jumping back to the left margin. Narrowing prose to 62–72 characters makes every paragraph feel effortless.',
    readTime: '2 min',
  },
  {
    id: 'fp-5',
    author: 'Nadia Hassan',
    handle: 'nadia.civic',
    topic: 'Digital Habits',
    postedAt: 'Yesterday',
    title: 'Replacing morning news scrolling with a single intentional query',
    body: 'Instead of opening four headline aggregators over coffee, I ask one concrete question about the topic I actually care to understand deeply today.',
    readTime: '3 min',
  },
  {
    id: 'fp-6',
    author: 'Lucas Lind',
    handle: 'lucas.local',
    topic: 'Offline Web',
    postedAt: 'Yesterday',
    title: 'Packing an offline reading folder before a long flight',
    body: 'Saving six rendered essays locally makes airplane mode feel like a quiet library instead of a connectivity crisis.',
    readTime: '2 min',
  },
  {
    id: 'fp-7',
    author: 'Priya Nair',
    handle: 'priya.mind',
    topic: 'Attention',
    postedAt: '2 days ago',
    title: 'Turning off every pulsing red dot changed my afternoon focus',
    body: 'Static, neutral indicators let me check messages on my schedule rather than reacting to someone else’s urgency timer.',
    readTime: '2 min',
  },
  {
    id: 'fp-8',
    author: 'Owen Wright',
    handle: 'owright.craft',
    topic: 'Minimalism',
    postedAt: '2 days ago',
    title: 'Closing tabs without regret',
    body: 'Knowing archived tabs are safely searchable removes the fear of missing out that usually keeps fifty browser tabs alive all week.',
    readTime: '1 min',
  },
  {
    id: 'fp-9',
    author: 'Mei-Ling Zhou',
    handle: 'meiling.tea',
    topic: 'Evening Rituals',
    postedAt: '3 days ago',
    title: 'A 9pm digital sunset on warm dusk paper',
    body: 'Switching to Sunset Reader and soft singing bowls an hour before sleep noticeably softens the transition away from work.',
    readTime: '2 min',
  },
  {
    id: 'fp-10',
    author: 'Jonah Becker',
    handle: 'jbecker.systems',
    topic: 'Tools',
    postedAt: '4 days ago',
    title: 'Why discrete page numbers encourage genuine reflection',
    body: 'Reaching “Page 3 of 3” closes the loop cleanly—giving your brain permission to step away and absorb what you just read.',
    readTime: '2 min',
  },
];

export const STARTER_OFFLINE_SNAPSHOTS: OfflineSnapshot[] = [
  {
    id: 'offline-starter-1',
    url: 'https://chromezen.local/guide/welcome',
    title: 'Welcome to Chrome Zen Offline Rendering',
    siteName: 'Chrome Zen Guide',
    byline: 'Chrome Zen Editorial',
    description: 'How the offline website renderer and Sunset Reader work together.',
    wordCount: 148,
    readingMinutes: 1,
    fetchedAt: Date.now() - 86400000,
    savedAt: Date.now() - 86400000,
    isOfflineSnapshot: true,
    strippedStats: {
      scriptsRemoved: 4,
      mediaBlocked: 1,
      overlaysRemoved: 2,
      adsRemoved: 3,
    },
    blocks: [
      { type: 'heading', level: 2, text: 'Browse Any Public Webpage, Calmly' },
      {
        type: 'paragraph',
        text: 'Type any public URL—like example.com or en.wikipedia.org/wiki/Mindfulness—into the address bar. Chrome Zen fetches the page safely through its reader proxy, removes scripts, autoplay media, pop-ups, and clutter, and renders clean structured typography.',
      },
      { type: 'heading', level: 2, text: 'Save Once, Read Offline Forever' },
      {
        type: 'paragraph',
        text: 'Click "Save Offline" on any rendered webpage or search result to store a full local snapshot in your browser. Even without an internet connection, your saved websites remain readable, searchable, and ready for Sunset Reader Mode.',
      },
      {
        type: 'quote',
        text: 'A calm browser protects not just your screen, but the stillness of your mind.',
      },
    ],
    links: [
      { text: 'Example Domain', href: 'https://example.com' },
      { text: 'Wikipedia — Mindfulness', href: 'https://en.wikipedia.org/wiki/Mindfulness' },
    ],
  },
];
