import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";

export function moveItem(ids: string[], id: string, toIndex: number): string[] {
  const rest = ids.filter((entry) => entry !== id);
  rest.splice(Math.max(0, Math.min(rest.length, toIndex)), 0, id);
  return rest;
}

/** Where the pointer puts the dragged row: after every other row whose middle is above it. */
function indexAtPointer(list: HTMLElement, draggedId: string, clientY: number): number {
  return [...list.querySelectorAll<HTMLElement>("[data-account-id]")]
    .filter((row) => row.dataset.accountId !== draggedId)
    .filter((row) => { const box = row.getBoundingClientRect(); return box.top + box.height / 2 < clientY; }).length;
}

/** Reorders rows by dragging a handle (mouse or touch) or with its arrow keys. Escape cancels a drag. */
export function useAccountReorder(input: {
  ids: string[];
  listRef: RefObject<HTMLElement | null>;
  onCommit: (ids: string[]) => void;
}) {
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null);
  const latest = useRef({ ...input, drag });
  latest.current = { ...input, drag };
  const draggingId = drag?.id ?? null;

  // Window listeners, not pointer capture: moving the row in the DOM would release the capture mid-drag.
  useEffect(() => {
    if (!draggingId) return;
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const cancel = () => setDrag(null);
    window.addEventListener("pointermove", (event) => {
      const list = latest.current.listRef.current;
      if (!list) return;
      const index = indexAtPointer(list, draggingId, event.clientY);
      setDrag((current) => current && { id: current.id, order: moveItem(current.order, draggingId, index) });
    }, options);
    window.addEventListener("pointerup", () => {
      const { drag: current, ids, onCommit } = latest.current;
      setDrag(null);
      if (current && current.order.join() !== ids.join()) onCommit(current.order);
    }, options);
    window.addEventListener("pointercancel", cancel, options);
    window.addEventListener("blur", cancel, options);
    window.addEventListener("keydown", (event) => { if (event.key === "Escape") cancel(); }, options);
    return () => listeners.abort();
  }, [draggingId]);

  function handleProps(id: string) {
    return {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.button === 0) setDrag({ id, order: input.ids });
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        const order = moveItem(input.ids, id, input.ids.indexOf(id) + (event.key === "ArrowUp" ? -1 : 1));
        if (order.join() !== input.ids.join()) input.onCommit(order);
      }
    };
  }

  return { order: drag?.order ?? input.ids, draggingId, handleProps };
}
