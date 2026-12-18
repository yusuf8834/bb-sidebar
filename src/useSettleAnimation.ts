import { useEffect, useRef, useState, type RefObject } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { useInboxEnvironment, useInboxActions } from "./InboxContext";
import { threadDisplayTitle } from "./inbox";
import { SETTLE_ANIMATIONS, settleChoiceOf, type SettleChoice } from "./sidebar-settings-values";
import { playScene } from "./lib/settle/play";
import "./settle-button.css";

export function pickAnimation(choice: SettleChoice) {
  return choice === "random" ? SETTLE_ANIMATIONS[Math.floor(Math.random() * SETTLE_ANIMATIONS.length)] : choice;
}

const rowDuration = { sweep: 520, ink: 180 };
// Successful settles unmount the row. Let the user retry if it stays put.
const recoverMs = 4000;

export function useSettleAnimation(thread: PluginSidebarThread, row: RefObject<HTMLElement | null>) {
  const { sidebarSettings, projectNameById } = useInboxEnvironment();
  const { settleThread } = useInboxActions();
  const [effect, setEffect] = useState<ReturnType<typeof pickAnimation>>();
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  function startSettle() {
    if (timer.current !== null) return;
    if (typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      settleThread(thread);
      return;
    }
    const selected = pickAnimation(settleChoiceOf(sidebarSettings?.settleAnimation));
    setEffect(selected);
    const send = () => {
      timer.current = window.setTimeout(() => {
        timer.current = null;
        setEffect(undefined);
      }, recoverMs);
      settleThread(thread);
    };
    if (selected === "ink" || selected === "sweep") {
      timer.current = window.setTimeout(send, rowDuration[selected]);
      return;
    }
    const card = row.current?.querySelector<HTMLElement>("[data-parent-card]");
    send();
    if (card)
      playScene(
        selected,
        card,
        threadDisplayTitle(thread),
        projectNameById.get(thread.projectId) ?? "",
        thread.environment?.branchName ?? "",
      );
  }
  return { effect, startSettle };
}
