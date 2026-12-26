import { useCallback, useEffect, useRef, useState } from 'react';
import { getAllJourneys, getAllVisits } from '../lib/db';
import { DEFAULT_SETTINGS, loadSettings, sanitizeSettings, saveSettings, SETTINGS_KEY } from '../lib/settings';
import type { JourneyRecord, Settings, VisitRecord } from '../lib/types';

export function useLiveData(refreshMs = 180) {
  const [journeys, setJourneys] = useState<JourneyRecord[]>([]);
  const [visits, setVisits] = useState<VisitRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const timer = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [j, v] = await Promise.all([getAllJourneys(), getAllVisits()]);
      setJourneys(j);
      setVisits(v);
    } finally {
      setLoading(false);
    }
  }, []);

  const scheduleReload = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void load();
    }, refreshMs);
  }, [load, refreshMs]);

  useEffect(() => {
    void load();
    const onMessage = (message: unknown) => {
      if (message && typeof message === 'object' && (message as { type?: string }).type === 'clicktrace:data-changed') {
        scheduleReload();
      }
    };
    const onStorage = (_changes: unknown, area: string) => {
      if (area === 'local') scheduleReload();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') scheduleReload();
    };
    chrome.runtime.onMessage.addListener(onMessage);
    chrome.storage.onChanged.addListener(onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.storage.onChanged.removeListener(onStorage);
      document.removeEventListener('visibilitychange', onVisible);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [load, scheduleReload]);

  return { journeys, visits, loading, reload: load };
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS, excludedDomains: [] });
  const [loaded, setLoaded] = useState(false);
  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    void loadSettings().then((s) => {
      settingsRef.current = s;
      setSettings(s);
      setLoaded(true);
    });
    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[SETTINGS_KEY]) {
        const next = sanitizeSettings(changes[SETTINGS_KEY].newValue);
        settingsRef.current = next;
        setSettings(next);
      }
    };
    chrome.storage.onChanged.addListener(onStorage);
    return () => chrome.storage.onChanged.removeListener(onStorage);
  }, []);

  const update = useCallback(async (patch: Partial<Settings>) => {
    const next = sanitizeSettings({ ...settingsRef.current, ...patch });
    settingsRef.current = next;
    setSettings(next);
    return saveSettings(next);
  }, []);

  return { settings, loaded, update };
}
