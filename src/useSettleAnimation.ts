import { useEffect, useRef, useState, type RefObject } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { useInboxEnvironment, useInboxActions } from "./InboxContext";
import { threadDisplayTitle } from "./inbox";
import { SETTLE_ANIMATIONS, settleChoiceOf, type SettleChoice } from "./sidebar-settings-values";
import { prepareAnimation } from "./lib/settle/play";
import { shouldAnimateSettle } from "./lib/settle/motion";
import "./settle-button.css";

export function pickAnimation(choice: SettleChoice) {
  return choice === "random" ? SETTLE_ANIMATIONS[Math.floor(Math.random() * SETTLE_ANIMATIONS.length)] : choice;
}

export function useSettleAnimation(thread: PluginSidebarThread, row: RefObject<HTMLElement | null>) {
  const { sidebarSettings, projectNameById, lifecycle } = useInboxEnvironment();
  const { settleThread, reserveSettleSlot } = useInboxActions();
  const pending = useRef(false);
  const exit = useRef<ReturnType<typeof prepareAnimation>>(undefined);
  const [height, setHeight] = useState<number>();
  // The RPC answers only after it has released the thread's resources, which a
  // slow host can hold up. The saved shelf move confirms the settle sooner.
  const isSettled = lifecycle.shelfFor(thread) === "settled";
  useEffect(() => {
    if (isSettled) exit.current?.confirm();
  }, [isSettled]);
  async function startSettle() {
    if (pending.current) return;
    const card = row.current?.querySelector<HTMLElement>("[data-parent-card]");
    const choice = settleChoiceOf(sidebarSettings?.settleAnimation);
    const animation =
      card && shouldAnimateSettle()
        ? prepareAnimation(
            pickAnimation(choice),
            card,
            threadDisplayTitle(thread),
            projectNameById.get(thread.projectId) ?? "",
            thread.environment?.branchName ?? "",
          )
        : undefined;
    const focused = row.current?.contains(document.activeElement) ? document.activeElement : null;
    exit.current = animation;
    if (animation) {
      // Answer the click now. The hidden row holds its original position, and
      // returns if the settle fails.
      reserveSettleSlot(thread.id, animation.slot);
      setHeight(row.current?.getBoundingClientRect().height);
      animation.slot.addEventListener("abort", () => setHeight(undefined), { once: true });
      animation.play();
    }
    pending.current = true;
    let settled = false;
    try {
      settled = await settleThread(thread, animation && { cancel: animation.cancel, random: choice === "random" });
    } finally {
      pending.current = false;
      if (settled) animation?.confirm();
      else if (animation) {
        animation.cancel();
        // Hiding the row dropped its focus. Give it back once the row renders.
        requestAnimationFrame(() => {
          if (focused instanceof HTMLElement && document.activeElement === document.body) focused.focus();
        });
      }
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
