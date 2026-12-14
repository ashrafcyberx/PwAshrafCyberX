'use client';

import { useCallback, useEffect, useState } from 'react';

const ENROLLED_KEY = 'sb_enrolled_batches';
const WATCHED_KEY = 'sb_watched_videos';
const XP_KEY = 'sb_xp';
const CHANGE_EVENT = 'sb-study-state-change';

function readJsonArray(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeJsonArray(key: string, value: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { key } }));
  } catch {
    /* ignore storage quota / private mode errors */
  }
}

function readXP(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(XP_KEY);
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

export function addXP(amount: number, _reason?: string): void {
  if (typeof window === 'undefined') return;
  const delta = Number(amount);
  if (!Number.isFinite(delta) || delta === 0) return;
  const next = Math.max(0, readXP() + Math.floor(delta));
  try {
    window.localStorage.setItem(XP_KEY, String(next));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { key: XP_KEY } }));
  } catch {
    /* ignore */
  }
}

export function useXP(): number {
  const [xp, setXp] = useState(0);

  useEffect(() => {
    const sync = () => setXp(readXP());
    sync();
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  return xp;
}

export function useEnrolledBatches() {
  const [enrolled, setEnrolled] = useState<string[]>([]);

  useEffect(() => {
    const sync = () => setEnrolled(readJsonArray(ENROLLED_KEY));
    sync();
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const enroll = useCallback((batchId: string) => {
    if (!batchId) return;
    const current = readJsonArray(ENROLLED_KEY);
    if (current.includes(batchId)) return;
    const next = [...current, batchId];
    setEnrolled(next);
    writeJsonArray(ENROLLED_KEY, next);
  }, []);

  const unenroll = useCallback((batchId: string) => {
    const current = readJsonArray(ENROLLED_KEY);
    const next = current.filter((id) => id !== batchId);
    setEnrolled(next);
    writeJsonArray(ENROLLED_KEY, next);
  }, []);

  return { enrolled, enroll, unenroll };
}

export function useWatchedVideos() {
  const [watched, setWatched] = useState<string[]>([]);

  useEffect(() => {
    const sync = () => setWatched(readJsonArray(WATCHED_KEY));
    sync();
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const toggleWatched = useCallback((videoId: string): boolean => {
    if (!videoId) return false;
    const current = readJsonArray(WATCHED_KEY);
    const exists = current.includes(videoId);
    const next = exists ? current.filter((id) => id !== videoId) : [...current, videoId];
    setWatched(next);
    writeJsonArray(WATCHED_KEY, next);
    return !exists;
  }, []);

  return { watched, toggleWatched };
}
