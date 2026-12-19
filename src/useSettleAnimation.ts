import { useRef, type RefObject } from "react";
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
  const { settleThread } = useInboxActions();
  const pending = useRef(false);
  return async function startSettle() {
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
    pending.current = true;
    let settled = false;
    try {
      settled = await settleThread(thread, animation && { cancel: animation.cancel, random: choice === "random" });
    } finally {
      pending.current = false;
      if (!settled) animation?.cancel();
    }
    if (settled) animation?.play();
  };
}
