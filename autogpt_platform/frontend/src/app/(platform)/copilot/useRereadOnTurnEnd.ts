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
    // Stop can finish before the last DB write. If the separate saved
    // notification is lost, read once more for a tab that stays open and
    // on return to this tab until a saved event or another turn supersedes it.
    let followUp: number | undefined;
    function reread() {
      chat.rereadIfIdle();
    }
    function clearFollowUp() {
      window.clearTimeout(followUp);
      window.removeEventListener("focus", reread);
    }
    function onNotification(notification: WebSocketNotification) {
      if (!needsReread(notification, chat.sessionId)) return;
      clearFollowUp();
      if (
        notification.type === "copilot_completion" &&
        notification.cancelled === true
      ) {
        followUp = window.setTimeout(reread, 10_000);
        window.addEventListener("focus", reread);
      }
      reread();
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
