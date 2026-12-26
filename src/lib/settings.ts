import type { Settings } from './types';
import { normalizeDomainInput } from './url';

export const SETTINGS_KEY = 'clicktrace:settings';

export const RETENTION_OPTIONS = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 180, label: '180 days' },
  { value: 365, label: '1 year' },
  { value: 0, label: 'Keep forever' },
];

export const DEFAULT_SETTINGS: Settings = {
  trackingEnabled: true,
  retentionDays: 90,
  excludedDomains: [],
};

export function sanitizeSettings(raw: unknown): Settings {
  // Always start with a fresh array so DEFAULT_SETTINGS is never mutated.
  const base: Settings = {
    trackingEnabled: DEFAULT_SETTINGS.trackingEnabled,
    retentionDays: DEFAULT_SETTINGS.retentionDays,
    excludedDomains: [],
  };
  if (!raw || typeof raw !== 'object') return base;
  const s = raw as Partial<Settings>;
  if (typeof s.trackingEnabled === 'boolean') base.trackingEnabled = s.trackingEnabled;
  if (typeof s.retentionDays === 'number' && Number.isFinite(s.retentionDays)) {
    base.retentionDays = Math.max(0, Math.min(3650, Math.floor(s.retentionDays)));
  }
  if (Array.isArray(s.excludedDomains)) {
    const seen = new Set<string>();
    for (const item of s.excludedDomains) {
      if (typeof item !== 'string') continue;
      const norm = normalizeDomainInput(item) ?? item.toLowerCase().trim();
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        base.excludedDomains.push(norm);
      }
    }
  }
  return base;
}

export async function loadSettings(): Promise<Settings> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const data = await chrome.storage.local.get(SETTINGS_KEY);
      return sanitizeSettings(data?.[SETTINGS_KEY]);
    }
  } catch {
    // fall through to defaults
  }
  return { ...DEFAULT_SETTINGS, excludedDomains: [] };
}

export async function saveSettings(settings: Settings): Promise<Settings> {
  const clean = sanitizeSettings(settings);
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: clean });
  }
  return clean;
}

export function isTrackingActive(settings: Settings): boolean {
  return settings.trackingEnabled === true;
}
