import { useMemo, useRef, useState } from "react";
import { buildEventWindowKey } from "../../../task/taskDetailWindowing";
import type { LiveEvent, LiveToolCall } from "../../../lib/types";
import { useLatestValueRef } from "../../../hooks/useLatestValueRef";
import type { TaskEventCursor } from "./taskDetailEventSync";
import type { TaskDetailEventsState, UseTaskDetailEventsOptions } from "./taskDetailEventTypes";

/** The loaded window of task events, live events waiting to join it, and the paging and catch-up guards. */
function useEventWindowState() {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [eventsHasOlder, setEventsHasOlder] = useState(false);
  const [eventsHasNewer, setEventsHasNewer] = useState(false);
  const [pendingLiveEvents, setPendingLiveEvents] = useState<LiveEvent[]>([]);
  const [isEventsBootstrapping, setIsEventsBootstrapping] = useState(false);
  const [isEventsPageLoading, setIsEventsPageLoading] = useState(false);
  const eventsRef = useLatestValueRef(events);
  const pendingLiveEventsRef = useLatestValueRef(pendingLiveEvents);
  const eventsPaginationInFlightRef = useRef(false);
  const lastSeenEventCursorRef = useRef<TaskEventCursor | null>(null);
  const eventsCatchUpInFlightRef = useRef(false);

  const notificationEvents = useMemo(
    () => events.filter((event) => event.type === "notification"),
    [events]
  );
  const eventsWindowKey = useMemo(() => buildEventWindowKey(events), [events]);

  return {
    events,
    setEvents,
    eventsHasOlder,
    setEventsHasOlder,
    eventsHasNewer,
    setEventsHasNewer,
    pendingLiveEvents,
    setPendingLiveEvents,
    isEventsBootstrapping,
    setIsEventsBootstrapping,
    isEventsPageLoading,
    setIsEventsPageLoading,
    notificationEvents,
    eventsWindowKey,
    eventsRef,
    pendingLiveEventsRef,
    eventsPaginationInFlightRef,
    lastSeenEventCursorRef,
    eventsCatchUpInFlightRef
  };
}

/** Tool calls running right now, the ones being interrupted, and whether the model is thinking. */
function useLiveActivityState() {
  const [liveToolCalls, setLiveToolCalls] = useState<LiveToolCall[]>([]);
  const [interruptingLiveToolCallIds, setInterruptingLiveToolCallIds] = useState<string[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  return { liveToolCalls, setLiveToolCalls, interruptingLiveToolCallIds, setInterruptingLiveToolCallIds, isThinking, setIsThinking };
}

/** The events feed element and the scroll position work queued for its next layout. */
function useEventFeedScrollRefs() {
  const eventsFeedRef = useRef<HTMLDivElement>(null);
  const eventsNearBottomRef = useRef(true);
  const pendingEventsBottomAlignRef = useRef(false);
  const pendingEventsPrependRef = useRef<{ scrollTop: number; scrollHeight: number } | null>(null);
  return { eventsFeedRef, eventsNearBottomRef, pendingEventsBottomAlignRef, pendingEventsPrependRef };
}

export function useTaskDetailEventState(options: UseTaskDetailEventsOptions): TaskDetailEventsState {
  const eventWindow = useEventWindowState();
  const liveActivity = useLiveActivityState();
  const feedScroll = useEventFeedScrollRefs();
  const activeTabRef = useLatestValueRef(options.activeTab);
  const activeTaskIdRef = useLatestValueRef(options.taskId);

  return { ...eventWindow, ...liveActivity, ...feedScroll, activeTabRef, activeTaskIdRef };
}
