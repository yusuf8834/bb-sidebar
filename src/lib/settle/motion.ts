import { BROWSER_EVENTS } from "../browser-events";
import { readStoredValue } from "../storage-codec";
import { STORAGE_KEYS } from "../storage-keys";
import { usePersistedPreference, type PreferenceCodec } from "../use-persisted-preference";

// A device's accessibility preference should only be overridden on that device.
const key = STORAGE_KEYS.settleWithReducedMotion.key;
const change = BROWSER_EVENTS.settleMotionChanged;
const codec: PreferenceCodec<boolean> = {
  fallback: () => false,
  decode: (stored) => stored === "true",
  encode: String,
  subscribe(listener) {
    window.addEventListener("storage", listener);
    window.addEventListener(change, listener);
    return () => {
      window.removeEventListener("storage", listener);
      window.removeEventListener(change, listener);
    };
  },
  notify: () => window.dispatchEvent(new Event(change)),
};

export function useSettleMotionOverride() {
  const [enabled, setEnabled] = usePersistedPreference(key, codec);
  function save(value: boolean) {
    setEnabled(value);
    return readStoredValue(key, codec) === value;
  }
  return { enabled, save };
}

// Read at click time so rows don't need their own settings subscriptions.
export function shouldAnimateSettle() {
  const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  return motion?.matches === false || readStoredValue(key, codec) === true;
}
