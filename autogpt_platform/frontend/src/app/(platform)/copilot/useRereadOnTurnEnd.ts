import { useBackendAPI } from "@/lib/autogpt-server-api/context";
import type { WebSocketNotification } from "@/lib/autogpt-server-api/types";
import { useEffect } from "react";

import type { TurnRuntime } from "./stream/turnRuntime";

/**
 * The chat can run turns in another tab or on another device, which this
 * tab never streams. The server says over the live connection when any turn
 * in the chat ends, so an idle chat reads itself again then, and once that
 * connection is back, since an end said while it was down is not said again.
 * It only listens: something else in the app has to open the live
 * connection, and without it the push never comes.
 */
export function useRereadOnTurnEnd(runtime: TurnRuntime | null) {
  const api = useBackendAPI();

  useEffect(() => {
    if (!runtime) return;
    const chat = runtime;
    // Stop can finish before the DB write. Back off after the first read,
    // keeping a focus fallback if the saved notification never arrives.
    let pendingTurn: string | undefined;
    let savedRead: (() => boolean) | undefined;
    let followUp: number | undefined;
    function checkStoppedTurn() {
      if (savedRead?.()) {
        clearFollowUp();
        return;
      }
      chat.rereadIfIdle();
    }
    function retry(index: number) {
      const delay = [10_000, 30_000, 60_000, 120_000, 300_000][index];
      if (!delay) return;
      followUp = window.setTimeout(() => {
        retry(index + 1);
        checkStoppedTurn();
      }, delay);
    }
    function clearFollowUp() {
      pendingTurn = undefined;
      savedRead = undefined;
      window.clearTimeout(followUp);
      window.removeEventListener("focus", checkStoppedTurn);
    }
    function onNotification(notification: WebSocketNotification) {
      if (!needsReread(notification, chat.sessionId)) return;
      if (
        notification.type === "copilot_completion" &&
        notification.cancelled === true
      ) {
        clearFollowUp();
        pendingTurn =
          typeof notification.turn_id === "string"
            ? notification.turn_id
            : undefined;
        retry(0);
        window.addEventListener("focus", checkStoppedTurn);
      } else if (
        notification.type === "copilot_refresh" &&
        pendingTurn &&
        notification.turn_id === pendingTurn
      ) {
        // A hint confirms the write, not the read. A delayed notification
        // from another turn cannot retire the pending recovery.
        savedRead ??= chat.trackSessionRead();
      }
      chat.rereadIfIdle();
    }
    const detachMessage = api.onWebSocketMessage(
      "notification",
      onNotification,
    );
    const detachReconnect = api.onWebSocketReconnect(() => chat.rereadIfIdle());
    return () => {
      clearFollowUp();
      detachMessage();
      detachReconnect();
    };
  }, [api, runtime]);
}

function needsReread(notification: WebSocketNotification, sessionId: string) {
  if (
    !("session_id" in notification) ||
    notification.session_id !== sessionId
  ) {
    return false;
  }
  // A slow Stop can finish the stream before the partial answer is saved.
  return (
    (notification.type === "copilot_completion" &&
      notification.event === "session_completed") ||
    (notification.type === "copilot_refresh" &&
      notification.event === "stopped_turn_saved")
  );
}
