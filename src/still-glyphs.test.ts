import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// bb draws a plugin's declared icon as a currentColor box cut to shape by an
// inline mask; a rule that removes every mask turns it into a filled square.
it("removes bb's shine mask but leaves the mask that draws a plugin's own icon", () => {
  const css = readFileSync("src/still-glyphs.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const maskResets = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(([, , body]) => /mask-image:\s*none/.test(body))
    .flatMap(([, selectors]) => selectors.split(",").map((selector) => selector.trim()));
  expect(maskResets).toEqual([".bb-sidebar-still", ".bb-sidebar-still *:not([data-plugin-icon-asset])"]);
});

// A Bot blinks and looks around forever. Its mark sits under the row's link, so
// only the row is ever hovered, and each kind of row needs its own exception.
// A hover card's own mark is never hovered either, so it is exempt by class.
it("holds a provider's moving mark still until its row is hovered", () => {
  const css = readFileSync("src/still-glyphs.css", "utf8");
  const [, selector, body] = css.match(/^(\.bb-sidebar-provider-glyph[^{]+)\{([^}]*)\}/m)!;
  expect(body).toContain("animation: none !important");
  for (const row of [
    ".bb-sidebar-moving-mark",
    "[data-parent-card]:hover *",
    "[data-child-thread-row]:hover *",
    "a:hover *",
  ]) {
    expect(selector).toContain(row);
  }
});
