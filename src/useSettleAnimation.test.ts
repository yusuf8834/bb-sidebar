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

it("keeps saved choices and defaults old or invalid caches to Random", () => {
  for (const settleAnimation of [undefined, "unknown", "random", ...SETTLE_ANIMATIONS]) {
    const decoded = decodeSettingsCache({ ...DEFAULT_SIDEBAR_SETTINGS, settleAnimation });
    expect(decoded?.settleAnimation).toBe(
      !settleAnimation || settleAnimation === "unknown" ? "random" : settleAnimation,
    );
  }
});
