import { useEffect } from "react";

/**
 * One shared clock that steps every "still running" indicator a few times a second.
 *
 * An infinite CSS animation makes the browser draw a new frame on every display refresh, up to 120
 * a second, for as long as it runs, and a task can run for hours. Stepping the indicators from this
 * clock draws 8 frames a second however many of them are on screen. The clock writes the phase to
 * the root element, and `styles/activity-indicators.css` draws each phase.
 */
export const ACTIVITY_PHASE_ATTRIBUTE = "data-activity-phase";
export const ACTIVITY_PHASE_COUNT = 8;
export const ACTIVITY_TICK_MS = 125;

let subscriberCount = 0;
let timer: number | null = null;
let phase = 0;
let reducedMotionQuery: MediaQueryList | null = null;

function prefersReducedMotion(): boolean {
  if (typeof window.matchMedia !== "function") return false;
  reducedMotionQuery ??= window.matchMedia("(prefers-reduced-motion: reduce)");
  return reducedMotionQuery.matches;
}

function advancePhase(): void {
  if (document.visibilityState !== "visible" || prefersReducedMotion()) return;
  phase = (phase + 1) % ACTIVITY_PHASE_COUNT;
  document.documentElement.setAttribute(ACTIVITY_PHASE_ATTRIBUTE, String(phase));
}

function subscribeToActivityClock(): () => void {
  subscriberCount += 1;
  if (timer === null) {
    timer = window.setInterval(advancePhase, ACTIVITY_TICK_MS);
  }
  return () => {
    subscriberCount -= 1;
    if (subscriberCount > 0 || timer === null) return;
    window.clearInterval(timer);
    timer = null;
  };
}

/** Keeps the shared clock running while the calling indicator is mounted. */
export function useActivityClock(): void {
  useEffect(subscribeToActivityClock, []);
}
