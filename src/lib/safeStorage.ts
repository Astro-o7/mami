import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';

// Storage can be missing or throw (private windows, embedded viewers). Fall back to memory
// so the app keeps working for the session instead of failing to start.
const memory = new Map<string, unknown>();

export const ls = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return (memory.get(`ls:${key}`) as string | undefined) ?? null;
    }
  },
  set(key: string, value: string) {
    memory.set(`ls:${key}`, value);
    try {
      localStorage.setItem(key, value);
    } catch {
      /* memory only */
    }
  },
  remove(key: string) {
    memory.delete(`ls:${key}`);
    try {
      localStorage.removeItem(key);
    } catch {
      /* memory only */
    }
  }
};

export async function get<T>(key: string): Promise<T | undefined> {
  try {
    return ((await idbGet(key)) as T | undefined) ?? (memory.get(key) as T | undefined);
  } catch {
    return memory.get(key) as T | undefined;
  }
}

export async function set(key: string, value: unknown) {
  memory.set(key, value);
  try {
    await idbSet(key, value);
  } catch {
    /* memory only */
  }
}

export async function del(key: string) {
  memory.delete(key);
  try {
    await idbDel(key);
  } catch {
    /* memory only */
  }
}
