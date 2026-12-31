import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ConversationNavigation } from "@meowbert/shared/conversation-organization";
import type { ApiClient } from "../../../../lib/api";

export type NavigationView = "map" | "messages";

export function readNavigationPreference(key: string): string | null {
  try { return window.localStorage.getItem(`conversation-navigation:${key}`); } catch { return null; }
}
function savePreference(key: string, value: string): void {
  try { window.localStorage.setItem(`conversation-navigation:${key}`, value); } catch { /* Storage may be unavailable. */ }
}

function parseSavedView(raw: string | null): NavigationView {
  if (raw === "messages" || raw === "list") return "messages";
  return "map";
}

function useNavigationView(taskId: string) {
  const [isOpen, setIsOpen] = useState(() => readNavigationPreference(`${taskId}:open`) === "true");
  const [view, setView] = useState<NavigationView>(() => parseSavedView(readNavigationPreference(`${taskId}:view`)));
  useEffect(() => {
    setIsOpen(readNavigationPreference(`${taskId}:open`) === "true");
    setView(parseSavedView(readNavigationPreference(`${taskId}:view`)));
  }, [taskId]);
  function selectView(next: NavigationView) {
    setView(next);
    savePreference(`${taskId}:view`, next);
  }
  function openView(next: NavigationView) {
    selectView(next);
    setIsOpen(true);
    savePreference(`${taskId}:open`, "true");
  }
  function close() {
    setIsOpen(false);
    savePreference(`${taskId}:open`, "false");
  }
  function toggle(next: NavigationView) {
    if (isOpen && view === next) close();
    else openView(next);
  }
  return {
    isOpen,
    setIsOpen,
    view,
    setView,
    selectView,
    openView,
    close,
    toggle,
    toggleMessages: () => toggle("messages")
  };
}

export function useConversationNavigation(input: {
  api: ApiClient;
  taskId: string;
  enabled: boolean;
  leafId: string | null;
  refreshKey: string;
  hasLiveMap?: boolean;
}) {
  const pane = useNavigationView(input.taskId);
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [width, setWidthState] = useState(() => Math.min(800, Math.max(380, Number(readNavigationPreference("width")) || 440)));
  const [expanded, setExpanded] = useState(false);
  const [data, setData] = useState<ConversationNavigation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setContainerWidth(element.clientWidth));
    observer.observe(element);
    setContainerWidth(element.clientWidth);
    return () => observer.disconnect();
  }, [input.enabled]);

  useEffect(() => { setData(null); setError(null); setExpanded(false); }, [input.taskId, input.enabled]);

  useEffect(() => {
    if (!input.enabled) return;
    let cancelled = false;
    const params = input.leafId ? `?activeLeafMessageId=${encodeURIComponent(input.leafId)}` : "";
    const timer = window.setTimeout(() => {
      void input.api.get<ConversationNavigation>(`/api/tasks/${input.taskId}/conversation/navigation${params}`)
        .then((next) => { if (!cancelled) { setData(next); setError(null); } })
        .catch((failure) => { if (!cancelled) setError(failure instanceof Error ? failure.message : "Unable to load navigation."); });
    }, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [input.api, input.taskId, input.leafId, input.refreshKey, input.enabled, retry]);

  const hasMapContent = Boolean(input.hasLiveMap || data?.progress || data?.outline);
  useEffect(() => {
    if (!input.enabled || data?.enabled === false) return;
    if (hasMapContent && containerWidth >= width + 640 && !readNavigationPreference(`${input.taskId}:revealed`)) {
      savePreference(`${input.taskId}:revealed`, "true");
      if (readNavigationPreference(`${input.taskId}:open`) === null) {
        pane.setView("map");
        pane.setIsOpen(true);
        savePreference(`${input.taskId}:view`, "map");
        savePreference(`${input.taskId}:open`, "true");
      }
    }
  }, [data?.enabled, hasMapContent, input.enabled, input.taskId, containerWidth, width]);

  function setWidth(value: number) {
    const next = Math.min(800, Math.max(380, value));
    setWidthState(next);
    savePreference("width", String(next));
  }

  return {
    ...pane,
    data,
    error,
    retry: () => setRetry((value) => value + 1),
    enabled: input.enabled && data?.enabled !== false,
    containerRef,
    containerWidth,
    width,
    setWidth,
    expanded,
    setExpanded,
    close: () => { pane.close(); setExpanded(false); }
  };
}

export type ConversationNavigationController = ReturnType<typeof useConversationNavigation>;
