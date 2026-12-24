import React, { useState, useEffect } from 'react';
import { Check, Trash2 } from 'lucide-react';
import type { JournalEntry } from '../../types';

const STORAGE_KEY = 'chrome-zen-journal-v1';

const SEED_ENTRIES: JournalEntry[] = [
  {
    id: 'seed-1',
    date: new Date().toLocaleDateString(),
    intention: 'Browse with purpose and pause briefly before opening high-stimulation sites.',
    gratitude: 'Quiet morning rainfall and warm herbal tea.',
    mood: 'serene',
  },
];

export const JournalPage: React.FC = () => {
  const [intention, setIntention] = useState('');
  const [gratitude, setGratitude] = useState('');
  const [mood, setMood] = useState<JournalEntry['mood']>('calm');
  const [savedBanner, setSavedBanner] = useState(false);
  const [entries, setEntries] = useState<JournalEntry[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as JournalEntry[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return SEED_ENTRIES;
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // ignore storage errors
    }
  }, [entries]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!intention.trim() && !gratitude.trim()) return;

    const newEntry: JournalEntry = {
      id: Date.now().toString(),
      date: new Date().toLocaleDateString(),
      intention: intention.trim(),
      gratitude: gratitude.trim(),
      mood,
    };
    setEntries((prev) => [newEntry, ...prev]);
    setIntention('');
    setGratitude('');
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 2600);
  };

  const deleteEntry = (id: string) => {
    setEntries((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <div className="min-h-full bg-[#F9F7FC] text-[#2E223D] py-10 px-6">
      <div className="max-w-3xl mx-auto space-y-8">
        <header className="border-b border-[#E6E0F0] pb-5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1E1926]">
            Mindful Journal
          </h1>
          <p className="text-sm text-[#655B75] mt-1">
            Anchor your session with a clear intention and one small gratitude. Saved locally.
          </p>
        </header>

        <form
          onSubmit={handleSave}
          className="rounded-3xl bg-white border border-[#E6E0F0] p-6 space-y-5"
        >
          <div className="flex items-center justify-between text-xs text-[#655B75]">
            <span className="tabular-nums">Today · {new Date().toLocaleDateString()}</span>
            {savedBanner && (
              <span className="flex items-center gap-1 text-[#4A237A] font-medium">
                <Check className="w-3.5 h-3.5" />
                Saved locally
              </span>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="journal-intention" className="block text-sm font-medium text-[#2E223D]">
              What is your intention for this browsing session?
            </label>
            <textarea
              id="journal-intention"
              value={intention}
              onChange={(e) => setIntention(e.target.value)}
              placeholder="Read two essays on architecture, then step away from the screen…"
              rows={3}
              className="w-full rounded-2xl bg-[#F9F7FC] border border-[#E2DCEB] px-4 py-3 text-sm text-[#2E223D] placeholder:text-[#7D748E] focus:outline-none focus:border-[#7A56B8]"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="journal-gratitude" className="block text-sm font-medium text-[#2E223D]">
              Something you appreciate right now
            </label>
            <input
              id="journal-gratitude"
              type="text"
              value={gratitude}
              onChange={(e) => setGratitude(e.target.value)}
              placeholder="Morning light through the window, a quiet hour…"
              className="w-full rounded-2xl bg-[#F9F7FC] border border-[#E2DCEB] px-4 py-2.5 text-sm text-[#2E223D] placeholder:text-[#7D748E] focus:outline-none focus:border-[#7A56B8]"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-[#2E223D]">Current tone</span>
            <div className="flex flex-wrap gap-2">
              {(['calm', 'focused', 'reflective', 'serene'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMood(m)}
                  aria-pressed={mood === m}
                  className={`px-4 py-2 rounded-xl text-xs font-medium capitalize transition-colors ${
                    mood === m
                      ? 'bg-[#4A237A] text-white'
                      : 'bg-[#F2EEF8] text-[#4E465E] hover:bg-[#E7E0F4]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={!intention.trim() && !gratitude.trim()}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#4A237A] hover:bg-[#3A1B61] disabled:bg-[#E9E4F2] disabled:text-[#8F86A0] text-white text-sm font-medium transition-colors"
          >
            Save Entry
          </button>
        </form>

        <section className="space-y-4">
          <h2 className="font-display text-base font-semibold text-[#2E223D]">Past entries</h2>
          {entries.length === 0 ? (
            <p className="text-sm text-[#655B75] py-6">No entries yet.</p>
          ) : (
            <div className="divide-y divide-[#EAE4F2] border-y border-[#EAE4F2]">
              {entries.map((entry) => (
                <div key={entry.id} className="py-5 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#655B75]">
                    <span className="tabular-nums">
                      {entry.date} · <span className="capitalize">{entry.mood}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteEntry(entry.id)}
                      aria-label={`Delete journal entry from ${entry.date}`}
                      className="p-1 rounded-lg text-[#8F86A0] hover:text-[#4A237A] hover:bg-[#ECE7F6] transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {entry.intention && (
                    <p className="text-[15px] text-[#2E223D] leading-relaxed">{entry.intention}</p>
                  )}
                  {entry.gratitude && (
                    <p className="text-xs text-[#655B75]">Grateful for: {entry.gratitude}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
