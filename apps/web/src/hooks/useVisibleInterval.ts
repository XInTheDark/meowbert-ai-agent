import { useEffect, useRef } from "react";

/**
 * Runs `tick` every `intervalMs` while the page is visible, and once more as soon as a hidden page
 * becomes visible again. A tick never starts while the previous one is still running. Pass `null`
 * to stop polling.
 */
export function useVisibleInterval(tick: () => unknown, intervalMs: number | null): void {
  const tickRef = useRef(tick);
  tickRef.current = tick;

  useEffect(() => {
    if (intervalMs === null) return;
    let running = false;
    let missedWhileHidden = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        await tickRef.current();
      } finally {
        running = false;
      }
    };
    const onTimer = () => {
      if (document.visibilityState === "visible") void run();
      else missedWhileHidden = true;
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible" || !missedWhileHidden) return;
      missedWhileHidden = false;
      void run();
    };
    const timer = window.setInterval(onTimer, intervalMs);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [intervalMs]);
}
