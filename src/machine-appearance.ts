import type { CSSProperties } from "react";

function luminance(rgb: readonly number[]): number {
  const linear = rgb.map((channel) => {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722;
}

/** Preserve the chosen hue while keeping machine icons and labels readable in both themes. */
function foregroundForTheme(color: string, darkTheme: boolean): string {
  const rgb = [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16));
  const background = darkTheme ? luminance([32, 32, 32]) : luminance([245, 245, 245]);
  for (let step = 0; step <= 20; step++) {
    const adjusted = rgb.map((value) => Math.round(value + (((darkTheme ? 255 : 0) - value) * step) / 20));
    const l = luminance(adjusted);
    if ((Math.max(l, background) + 0.05) / (Math.min(l, background) + 0.05) >= 4.5) {
      return `#${adjusted.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
    }
  }
  return darkTheme ? "#ffffff" : "#000000";
}

/**
 * CSS custom properties for a machine's accent color and readable light/dark
 * foregrounds. Theme rules in `theme.css` derive subtle card background tints
 * and hover/active states from `--bb-sidebar-machine`.
 */
export function machineColorStyle(color: string): CSSProperties {
  return {
    "--bb-sidebar-machine": color,
    "--bb-sidebar-machine-fg-light": foregroundForTheme(color, false),
    "--bb-sidebar-machine-fg-dark": foregroundForTheme(color, true),
  } as CSSProperties;
}
