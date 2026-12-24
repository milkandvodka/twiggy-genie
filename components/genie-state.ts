'use client';
import { useSyncExternalStore } from 'react';
import type { Mood } from './world/genie';

interface GenieState {
  mood: Mood;
  /** What Genie is up to, in words, under the picture. */
  line: string;
  /** The dish it holds up while it offers an order. */
  dish: string;
  /** Whether a conversation has started, so that Genie makes room for it on a small screen. */
  talking: boolean;
}
const start: GenieState = { mood: 'idle', line: 'Hungry? Tell me.', dish: '', talking: false };
let state = start;
const listeners = new Set<() => void>();

/** Any part of the page can tell Genie what is going on. */
export function tellGenie(change: Partial<GenieState>) {
  state = { ...state, ...change };
  listeners.forEach(l => l());
}
/** How loud it is right now, from 0 to 1. Read for every picture, so it isn't state. */
export const loudness = { now: () => 0 };

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const useGenie = () => useSyncExternalStore(subscribe, () => state, () => start);
