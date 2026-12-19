import { useRef, useState, type RefObject } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { useInboxEnvironment, useInboxActions } from "./InboxContext";
import { threadDisplayTitle } from "./inbox";
import { SETTLE_ANIMATIONS, settleChoiceOf, type SettleChoice } from "./sidebar-settings-values";
import { prepareAnimation } from "./lib/settle/play";
import "./settle-button.css";

export function pickAnimation(choice: SettleChoice) {
  return choice === "random" ? SETTLE_ANIMATIONS[Math.floor(Math.random() * SETTLE_ANIMATIONS.length)] : choice;
}

export function useSettleAnimation(thread: PluginSidebarThread, row: RefObject<HTMLElement | null>) {
  const { sidebarSettings, projectNameById } = useInboxEnvironment();
  const { settleThread, reserveSettleSlot } = useInboxActions();
  const pending = useRef(false);
  const [height, setHeight] = useState<number>();
  async function startSettle() {
    if (pending.current) return;
    const card = row.current?.querySelector<HTMLElement>("[data-parent-card]");
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const choice = settleChoiceOf(sidebarSettings?.settleAnimation);
    const animation =
      card && motion && !motion.matches
        ? prepareAnimation(
            pickAnimation(choice),
            card,
            threadDisplayTitle(thread),
            projectNameById.get(thread.projectId) ?? "",
            thread.environment?.branchName ?? "",
          )
        : undefined;
    // The lifecycle invalidation can beat the RPC response. Reserve the
    // original position now, but leave the card intact until success.
    const slotHeight = animation ? row.current?.getBoundingClientRect().height : undefined;
    if (animation) reserveSettleSlot(thread.id, animation.slot);
    pending.current = true;
    let settled = false;
    try {
      settled = await settleThread(thread, animation && { cancel: animation.cancel, random: choice === "random" });
    } finally {
      pending.current = false;
      if (!settled) animation?.cancel();
    }
    if (settled && animation && !animation.slot.aborted) {
      if (!row.current?.isConnected) return animation.cancel();
      setHeight(slotHeight);
      animation.slot.addEventListener("abort", () => setHeight(undefined), { once: true });
      animation.play();
    }
  }
  const slotProps =
    height === undefined
      ? undefined
      : {
          inert: true,
          style: { height, visibility: "hidden" as const, overflow: "hidden" },
        };
  return { startSettle, slotProps };
}
