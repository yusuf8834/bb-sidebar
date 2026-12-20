/**
 * A dragged row or group. Lifted, not faded: the unit under the cursor is the
 * one the user is acting on, so it should read as the most present thing on
 * the shelf. The two stacked gradients put an opaque sidebar base under the
 * accent tint, because a translucent unit would let the rows it passes over
 * show straight through it.
 */
export const DRAG_LIFT_CLASS =
  "bg-[linear-gradient(var(--sidebar-accent),var(--sidebar-accent)),linear-gradient(var(--sidebar),var(--sidebar))] shadow-lg ring-1 ring-sidebar-border";

/** FLIP only the visual layer; insertion continues to use untransformed li slots. */
export function createDragPreview(list: HTMLElement, grip?: { anchor?: HTMLElement; startY: number }) {
  const centered = grip && !grip.anchor;
  let lifted = grip?.anchor?.closest<HTMLElement>("[data-drag-visual]");
  const grabOffset = grip && lifted ? grip.startY - lifted.getBoundingClientRect().top : 0;
  let pointerY = grip?.startY ?? 0;
  // React moves the li to preview the drop. Compensate on the inner card
  // before paint. A child grows into a full card, centered on the pointer.
  function follow(y: number) {
    pointerY = y;
    const slot = lifted?.parentElement;
    if (!lifted || !slot) return;
    const gripY = centered
      ? (lifted.querySelector("[data-parent-card]")?.getBoundingClientRect().height ?? 0) / 2
      : grabOffset;
    const offset = y - gripY - slot.getBoundingClientRect().top;
    lifted.style.transform = `translate3d(0, ${offset}px, 0)`;
  }

  const effects = new Map<HTMLElement, Animation>();
  let positions: Map<HTMLElement, number> | null = null;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const visuals = () =>
    Array.from(list.children).flatMap((row) => {
      const visual = row.querySelector<HTMLElement>(":scope > [data-drag-visual]");
      return visual && visual !== lifted && !row.hasAttribute("data-live-placement") ? [visual] : [];
    });
  function cancelEffects() {
    for (const effect of effects.values()) effect.cancel();
    effects.clear();
  }
  function onMotionChange() {
    if (reducedMotion?.matches) {
      positions = null;
      cancelEffects();
    }
  }
  list.setAttribute("data-drag-preview", "");
  reducedMotion?.addEventListener("change", onMotionChange);
  return {
    follow,
    capture() {
      // Several pointer events can precede one React commit. Keep the first
      // snapshot, including the current transform of any unfinished effect.
      if (positions || reducedMotion?.matches) return;
      const top = list.getBoundingClientRect().top;
      positions = new Map(visuals().map((visual) => [visual, visual.getBoundingClientRect().top - top]));
    },
    play() {
      if (centered) lifted = list.querySelector<HTMLElement>(":scope > [data-live-placement] > [data-drag-visual]");
      follow(pointerY);
      if (!positions) return;
      const previous = positions;
      positions = null;
      cancelEffects();
      if (reducedMotion?.matches) return;
      // Relative coordinates exclude scrolling between capture and commit.
      const top = list.getBoundingClientRect().top;
      for (const visual of visuals()) {
        const oldTop = previous.get(visual);
        if (oldTop === undefined || typeof visual.animate !== "function") continue;
        const delta = oldTop - (visual.getBoundingClientRect().top - top);
        if (Math.abs(delta) < 0.5) continue;
        const effect = visual.animate([{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }], {
          duration: 150,
          easing: "ease-out",
        });
        effects.set(visual, effect);
        effect.onfinish = () => {
          if (effects.get(visual) === effect) effects.delete(visual);
        };
      }
    },
    destroy(drop = false) {
      positions = null;
      // A successful reorder keeps the same slots. Let the other cards
      // finish sliding and settle the lifted card into the visible gap.
      if (!drop || reducedMotion?.matches) cancelEffects();
      if (lifted) {
        const from = lifted.style.transform;
        lifted.style.removeProperty("transform");
        if (drop && from && !reducedMotion?.matches && typeof lifted.animate === "function") {
          lifted.animate([{ transform: from }, { transform: "none" }], { duration: 110, easing: "ease-out" });
        }
      }
      reducedMotion?.removeEventListener("change", onMotionChange);
      list.removeAttribute("data-drag-preview");
    },
  };
}
