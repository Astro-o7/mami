import type { Backend } from './types';
import { createDemoBackend } from './demo';

export const firebaseConfigured = Boolean(import.meta.env.VITE_FIREBASE_API_KEY && import.meta.env.VITE_FIREBASE_PROJECT_ID);

let instance: Promise<Backend> | null = null;

/** Firebase when configured, otherwise a local demo with a simulated group. */
export function getBackend(): Promise<Backend> {
  instance ??= firebaseConfigured ? import('./firebase').then((m) => m.createFirebaseBackend()) : Promise.resolve(createDemoBackend());
  return instance;
}

export type * from './types';
