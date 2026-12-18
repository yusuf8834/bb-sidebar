import type { SettleChoice } from "../../sidebar-settings-values";
import { crew } from "./crew";
import { drawing, rowY, width } from "./drawing";
import { singularity } from "./event-horizon";
import { origamiCrane, rubberStamp, tube } from "./flight";
import { paperwork } from "./paperwork";

type Scene = Exclude<SettleChoice, "random" | "ink" | "sweep">;
const duration: Record<Scene, number> = {
  tube: 700,
  stamp: 1070,
  crane: 1410,
  crew: 2740,
  "event-horizon": 2250,
  paperwork: 4060,
};

// Render the thread once for the narrow strips that spiral into the black hole.
function rowImage(title: string, project: string, branch: string) {
  const sheet = document.createElement("canvas");
  sheet.width = width * 3;
  sheet.height = 70 * 3;
  const ctx = sheet.getContext("2d");
  if (!ctx) return null;
  ctx.scale(3, 3);
  ctx.translate(0, 35 - rowY);
  drawing(ctx, title, project, branch, 0).target();
  return sheet;
}

// The sidebar owns the overlay so the action can finish and unmount its row
// immediately. Never intercept the user's next click or stack multiple scenes.
export function playScene(scene: Scene, card: HTMLElement, title: string, project: string, branch: string) {
  const root = card.closest<HTMLElement>("[data-bb-sidebar-root]");
  if (!root) return;
  const box = root.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const scale = box.width / width;
  const height = box.height / scale;
  const row = card.getBoundingClientRect();
  const start = (row.top + row.height / 2 - box.top) / scale;
  const shelfHeader = root.querySelector('section[aria-label="Settled"] button')?.getBoundingClientRect();
  const destination = shelfHeader?.height ? (shelfHeader.top + shelfHeader.height / 2 - box.top) / scale : height - 28;
  const bottom = Math.min(height - 18, Math.max(start + 42, destination));
  const offset = start - rowY;
  const draw = drawing(ctx, title, project, branch, bottom - offset);
  const sheet = scene === "event-horizon" ? rowImage(title, project, branch) : null;
  const density = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(box.width * density);
  canvas.height = Math.round(box.height * density);
  canvas.dataset.settleScene = scene;
  canvas.setAttribute("aria-hidden", "true");
  canvas.className = "pointer-events-none absolute inset-0 z-30 size-full";
  root.querySelector("canvas[data-settle-scene]")?.remove();
  root.append(canvas);

  const events = new AbortController();
  const stop = () => {
    events.abort();
    canvas.remove();
  };
  const options = { signal: events.signal, passive: true, capture: true };
  root.addEventListener("pointerdown", stop, options);
  root.addEventListener("wheel", stop, options);
  root.addEventListener("keydown", stop, options);
  window.addEventListener("resize", stop, options);
  const started = performance.now();
  const frame = (now: number) => {
    const elapsed = Math.max(0, now - started);
    if (!canvas.isConnected || elapsed >= duration[scene]) {
      stop();
      return;
    }
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (scene === "paperwork") {
      // Keep the stage visible even for rows near the bottom of the list.
      const stage = Math.min(1, height / 380);
      const margin = Math.max(0, (height - 420) / 2);
      ctx.translate((width * (1 - stage)) / 2, margin);
      ctx.scale(stage, stage);
      paperwork(draw, elapsed, height / stage, (start - margin) / stage);
    } else {
      ctx.translate(0, offset);
      switch (scene) {
        case "tube":
          tube(draw, elapsed);
          break;
        case "stamp":
          rubberStamp(draw, elapsed);
          break;
        case "crane":
          origamiCrane(draw, elapsed);
          break;
        case "crew":
          crew(draw, elapsed);
          break;
        case "event-horizon":
          if (sheet) singularity(draw, elapsed, sheet, height, offset);
          break;
      }
    }
    requestAnimationFrame(frame);
  };
  frame(started);
}
