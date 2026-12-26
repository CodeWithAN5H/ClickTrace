import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, isTrackingActive, sanitizeSettings } from '../src/lib/settings';

describe('settings', () => {
  it('returns defaults for invalid input without mutating DEFAULT_SETTINGS', () => {
    const a = sanitizeSettings(null);
    expect(a).toEqual({ trackingEnabled: true, retentionDays: 90, excludedDomains: [] });
    a.excludedDomains.push('example.com');
    expect(DEFAULT_SETTINGS.excludedDomains).toEqual([]);
    const b = sanitizeSettings(undefined);
    expect(b.excludedDomains).toEqual([]);
  });

  it('does not mutate defaults when sanitizing excluded domains twice', () => {
    const first = sanitizeSettings({ excludedDomains: ['Example.com', 'https://www.example.com', 'mail.example.com'] });
    expect(first.excludedDomains).toEqual(['example.com', 'mail.example.com']);
    const second = sanitizeSettings(first);
    expect(second.excludedDomains).toEqual(['example.com', 'mail.example.com']);
    expect(DEFAULT_SETTINGS.excludedDomains).toEqual([]);
  });

  it('clamps retention and validates booleans', () => {
    expect(sanitizeSettings({ retentionDays: -5 }).retentionDays).toBe(0);
    expect(sanitizeSettings({ retentionDays: 99999 }).retentionDays).toBe(3650);
    expect(sanitizeSettings({ retentionDays: NaN }).retentionDays).toBe(90);
    expect(sanitizeSettings({ trackingEnabled: false }).trackingEnabled).toBe(false);
    expect(sanitizeSettings({ trackingEnabled: 'yes' }).trackingEnabled).toBe(true);
  });

  it('skips non-string excluded domains', () => {
    const s = sanitizeSettings({ excludedDomains: [1, null, 'bank.example', {}] as unknown[] });
    expect(s.excludedDomains).toEqual(['bank.example']);
  });

  it('reports tracking state', () => {
    expect(isTrackingActive({ trackingEnabled: true, retentionDays: 90, excludedDomains: [] })).toBe(true);
    expect(isTrackingActive({ trackingEnabled: false, retentionDays: 90, excludedDomains: [] })).toBe(false);
  });
});
