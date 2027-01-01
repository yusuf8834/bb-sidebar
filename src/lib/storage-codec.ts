import { safeSetItem } from "./safe-storage";

export interface StorageCodec<T> {
  storage?: "local" | "session";
  decode(stored: string | null): T | null;
  encode(value: T): string;
  // Pruning affects storage only; live RPC or UI state can remain complete.
  prune?(value: T): T;
}

export function readStorageRaw(key: string, storage: "local" | "session" = "local"): string | null {
  try {
    return (storage === "session" ? window.sessionStorage : window.localStorage).getItem(key);
  } catch {
    return null;
  }
}

export function decodeStoredValue<T>(stored: string | null, codec: StorageCodec<T>): T | null {
  try {
    return codec.decode(stored);
  } catch {
    return null;
  }
}

export function readStoredValue<T>(key: string, codec: StorageCodec<T>): T | null {
  try {
    return codec.decode((codec.storage === "session" ? window.sessionStorage : window.localStorage).getItem(key));
  } catch {
    return null;
  }
}

export function writeStoredValue<T>(key: string, codec: StorageCodec<T>, value: T): boolean {
  return safeSetItem(key, codec.encode(codec.prune ? codec.prune(value) : value), codec.storage);
}

export const threadTimestampsCodec: StorageCodec<ReadonlyMap<string, number>> = {
  decode: (stored) => {
    if (stored === null) return null;
    const parsed: unknown = JSON.parse(stored);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const map = new Map<string, number>();
    for (const [id, timestamp] of Object.entries(parsed)) {
      if (typeof timestamp === "number" && Number.isFinite(timestamp)) map.set(id, timestamp);
    }
    return map;
  },
  encode: (value) => JSON.stringify(Object.fromEntries(value)),
};
