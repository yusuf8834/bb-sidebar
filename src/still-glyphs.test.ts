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
