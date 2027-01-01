import type { SettleChoice } from "../../sidebar-settings-values";
import { crew } from "./crew";
import { drawing, rowY, width } from "./drawing";
import { singularity } from "./event-horizon";
import { origamiCrane, rubberStamp, tube } from "./flight";
import { paperwork } from "./paperwork";

type Animation = Exclude<SettleChoice, "random">;
type Scene = Exclude<Animation, "ink" | "sweep">;
const duration: Record<Animation, number> = {
  sweep: 840,
  ink: 720,
  tube: 1500,
  stamp: 1960,
  crane: 2180,
  crew: 2740,
  "event-horizon": 2250,
  paperwork: 4060,
};

// The card can clear its slot before the illustration lands or fades out.
// Keep the CSS effects in place until their overlay is removed.
const exitAt: Record<Scene, number> = {
  tube: 880, // capsule in flight
  stamp: 1600, // stamped card has dropped
  crane: 1190, // folded and flying
  crew: 1620, // demolition complete
  "event-horizon": 1380, // last strip absorbed
  paperwork: 1100, // card lifted behind the curtain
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

// An invalidation can remove the original row before the settle RPC resolves.
// Keep only a non-interactive, visual copy for the two row-sized CSS effects.
function rowCopy(card: HTMLElement, effect: "ink" | "sweep") {
  const copy = card.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.removeAttribute("data-parent-card");
  copy.dataset.settling = effect;
  for (const node of copy.querySelectorAll("[id], [data-sidebar-thread-id], [data-thread-control]")) {
    node.removeAttribute("id");
    node.removeAttribute("data-sidebar-thread-id");
    node.removeAttribute("data-sidebar-thread-shortcut-target");
    node.removeAttribute("data-thread-control");
  }
  copy.querySelectorAll("a").forEach((link) => link.removeAttribute("href"));
  if (effect === "sweep") {
    const sweep = document.createElement("span");
    sweep.className = "bb-sidebar-settle-sweep";
    copy.prepend(sweep);
    copy.querySelector(".bb-sidebar-settle")?.setAttribute("data-settling", "");
  }
  return copy;
}

export function prepareAnimation(effect: Animation, card: HTMLElement, title: string, project: string, branch: string) {
  const root = card.closest<HTMLElement>("[data-bb-sidebar-root]");
  if (!root) return;
  const box = root.getBoundingClientRect();
  const row = card.getBoundingClientRect();
  const overlay = document.createElement("div");
  overlay.dataset.settleOverlay = effect;
  overlay.setAttribute("aria-hidden", "true");
  overlay.className = "absolute z-30 cursor-pointer";
  if (effect === "sweep" || effect === "ink") {
    Object.assign(overlay.style, {
      top: row.top - box.top + "px",
      left: row.left - box.left + "px",
      width: row.width + "px",
      height: row.height + "px",
      background: "var(--sidebar)",
    });
    overlay.append(rowCopy(card, effect));
  } else {
    overlay.classList.add("inset-0");
  }

  // The Undo toast can outlive both the row and the animation. Its callback
  // cancels only this attempt, even if another thread has since settled.
  const controller = new AbortController();
  const { signal } = controller;
  // The animation starts on click, before the server answers. The row's space
  // closes only once the card has left and the settle is confirmed, so a slow
  // answer never puts the card back for a moment.
  const slot = new AbortController();
  let hasLeft = false;
  let isConfirmed = false;
  const closeSlot = () => {
    if (hasLeft && isConfirmed) slot.abort();
  };
  const release = () => {
    hasLeft = true;
    closeSlot();
  };
  const confirm = () => {
    isConfirmed = true;
    closeSlot();
  };
  signal.addEventListener("abort", release, { once: true });
  // Ends the animation alone. An unanswered settle keeps the row's space.
  const stop = () => controller.abort();
  // Ends the attempt: the settle failed or was undone, so the row returns.
  const cancel = () => {
    confirm();
    stop();
  };
  const options = { signal, passive: true, capture: true };
  // If the user moves on, skip the rest of the animation.
  root.addEventListener(
    "pointerdown",
    (event) => {
      if (!overlay.contains(event.target as Node)) stop();
    },
    options,
  );
  root.addEventListener("wheel", stop, options);
  root.addEventListener("keydown", stop, options);
  window.addEventListener("resize", stop, options);

  function play() {
    if (signal.aborted || !root?.isConnected) return cancel();
    // Keep the overlay as the hit target until click, including on touch.
    // Removing it on pointerdown can send the click to the newly exposed row.
    const dismiss = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      stop();
    };
    for (const type of ["click", "auxclick", "contextmenu"]) overlay.addEventListener(type, dismiss, { signal });
    root.querySelector("[data-settle-overlay]")?.remove();
    root.append(overlay);
    const timeout = window.setTimeout(stop, duration[effect]);
    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timeout);
        overlay.remove();
      },
      { once: true },
    );
    if (effect !== "sweep" && effect !== "ink") {
      playScene(effect, { root, overlay, box, row }, { title, project, branch }, stop, release);
    }
  }
  return { play, confirm, cancel, slot: slot.signal };
}

function playScene(
  scene: Scene,
  { root, overlay, box, row }: { root: HTMLElement; overlay: HTMLElement; box: DOMRect; row: DOMRect },
  { title, project, branch }: { title: string; project: string; branch: string },
  stop: () => void,
  release: () => void,
) {
  if (!box.width || !box.height) return stop();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return stop();
  const scale = box.width / width;
  const height = box.height / scale;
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
  overlay.append(canvas);
  const started = performance.now();
  let released = false;
  const frame = (now: number) => {
    const elapsed = Math.max(0, now - started);
    if (!canvas.isConnected || elapsed >= duration[scene]) {
      stop();
      return;
    }
    if (!released && elapsed >= exitAt[scene]) {
      released = true;
      release();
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
