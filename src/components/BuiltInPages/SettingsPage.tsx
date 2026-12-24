import React, { useState } from 'react';
import { Plus, X, RotateCcw } from 'lucide-react';
import type { FrictionSettings } from '../../types';
import { DEFAULT_FRICTION_DOMAINS } from '../../utils/browserLogic';

interface SettingsPageProps {
  frictionSettings: FrictionSettings;
  onUpdateFriction: (next: FrictionSettings) => void;
  onOpenOfflineLibrary: () => void;
  onOpenFeed: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  frictionSettings,
  onUpdateFriction,
  onOpenOfflineLibrary,
  onOpenFeed,
}) => {
  const [newDomain, setNewDomain] = useState('');

  const addDomain = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0];
    if (!cleaned || !cleaned.includes('.')) return;
    if (frictionSettings.domains.includes(cleaned)) {
      setNewDomain('');
      return;
    }
    onUpdateFriction({
      ...frictionSettings,
      domains: [...frictionSettings.domains, cleaned],
    });
    setNewDomain('');
  };

  const removeDomain = (domain: string) => {
    onUpdateFriction({
      ...frictionSettings,
      domains: frictionSettings.domains.filter((d) => d !== domain),
    });
  };

  return (
    <div className="min-h-full bg-[#F9F7FC] text-[#2E223D] py-10 px-6">
      <div className="max-w-3xl mx-auto space-y-8">
        <header className="border-b border-[#E6E0F0] pb-5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1E1926]">
            Sanctuary Settings
          </h1>
          <p className="text-sm text-[#655B75] mt-1">
            Customize intentional friction rules and mindful browsing preferences.
          </p>
        </header>

        {/* Friction Guard Section */}
        <section className="space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#2E223D]">
                Intentional Friction Prompts
              </h2>
              <p className="text-xs text-[#655B75] mt-1">
                Shows a gentle breathing pause before opening high-stress news or social feeds.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={frictionSettings.enabled}
              onClick={() => onUpdateFriction({ ...frictionSettings, enabled: !frictionSettings.enabled })}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                frictionSettings.enabled
                  ? 'bg-[#4A237A] text-white'
                  : 'bg-[#E9E4F2] text-[#655B75]'
              }`}
            >
              {frictionSettings.enabled ? 'Enabled' : 'Paused'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 py-3 border-y border-[#EAE4F2]">
            <label htmlFor="friction-seconds" className="text-sm text-[#2E223D]">
              Breathing pause duration
            </label>
            <div className="flex items-center gap-2">
              {[3, 5, 10].map((secs) => (
                <button
                  key={secs}
                  type="button"
                  onClick={() => onUpdateFriction({ ...frictionSettings, cooldownSeconds: secs })}
                  className={`px-3 py-1 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                    frictionSettings.cooldownSeconds === secs
                      ? 'bg-[#ECE7F6] text-[#4A237A]'
                      : 'text-[#655B75] hover:bg-white'
                  }`}
                >
                  {secs}s
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={addDomain} className="flex gap-2.5">
            <label htmlFor="add-friction-domain" className="sr-only">
              Add domain to friction list
            </label>
            <input
              id="add-friction-domain"
              type="text"
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder="Add a domain (e.g. bbc.com, news.google.com)"
              className="flex-1 rounded-full bg-white border border-[#DED7EA] focus:border-[#7A56B8] px-4 py-2 text-sm text-[#2E223D] placeholder:text-[#7D748E] focus:outline-none"
            />
            <button
              type="submit"
              className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4A237A] hover:bg-[#3A1B61] text-white text-xs font-medium whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </form>

          <div className="divide-y divide-[#EAE4F2] border-y border-[#EAE4F2]">
            {frictionSettings.domains.map((domain) => (
              <div key={domain} className="py-2.5 flex items-center justify-between text-sm">
                <span className="font-mono-url text-xs text-[#2E223D]">{domain}</span>
                <button
                  type="button"
                  onClick={() => removeDomain(domain)}
                  aria-label={`Remove ${domain}`}
                  className="p-1 rounded-lg text-[#8F86A0] hover:text-[#4A237A] hover:bg-[#ECE7F6] transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              onUpdateFriction({
                enabled: true,
                cooldownSeconds: 5,
                domains: [...DEFAULT_FRICTION_DOMAINS],
              })
            }
            className="flex items-center gap-1.5 text-xs font-medium text-[#655B75] hover:text-[#4A237A]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset default list</span>
          </button>
        </section>

        {/* Quick Links */}
        <section className="pt-6 border-t border-[#E6E0F0] flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onOpenOfflineLibrary}
            className="px-4 py-2 rounded-xl bg-white border border-[#DED7EA] hover:bg-[#F2EEF8] text-xs font-medium text-[#2E223D] transition-colors"
          >
            Open Offline Library
          </button>
          <button
            type="button"
            onClick={onOpenFeed}
            className="px-4 py-2 rounded-xl bg-white border border-[#DED7EA] hover:bg-[#F2EEF8] text-xs font-medium text-[#2E223D] transition-colors"
          >
            Open Paginated Quiet Feed
          </button>
        </section>
      </div>
    </div>
  );
};
