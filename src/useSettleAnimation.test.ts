// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { DEFAULT_SIDEBAR_SETTINGS, SETTLE_ANIMATIONS } from "./sidebar-settings-values";
import { decodeSettingsCache } from "./lib/settings-cache-codec";
import { pickAnimation } from "./useSettleAnimation";

it("draws again for each Random settle and leaves explicit choices alone", () => {
  const random = vi.spyOn(Math, "random");
  try {
    for (const [index, animation] of SETTLE_ANIMATIONS.entries()) {
      random.mockReturnValueOnce((index + 0.5) / SETTLE_ANIMATIONS.length);
      expect(pickAnimation(animation)).toBe(animation);
      expect(pickAnimation("random")).toBe(animation);
    }
    expect(random).toHaveBeenCalledTimes(SETTLE_ANIMATIONS.length);
  } finally {
    random.mockRestore();
  }
});

it("keeps valid choices and falls back to the sweep for old or invalid caches", () => {
  for (const settleAnimation of [undefined, "unknown", "random", "ink"]) {
    const decoded = decodeSettingsCache({ ...DEFAULT_SIDEBAR_SETTINGS, settleAnimation });
    expect(decoded?.settleAnimation).toBe(
      settleAnimation === "random" || settleAnimation === "ink" ? settleAnimation : "sweep",
    );
  }
});
