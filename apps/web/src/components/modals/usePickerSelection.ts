import { useCallback, useState, type MouseEvent } from "react";
import type { EnvironmentFileEntry } from "../../lib/types";

function togglePath(paths: Set<string>, relativePath: string): Set<string> {
  const next = new Set(paths);
  if (next.has(relativePath)) {
    next.delete(relativePath);
  } else {
    next.add(relativePath);
  }
  return next;
}

/** Which entries of a file picker's listing are selected, and the anchor for shift-click ranges. */
export function usePickerSelectionState() {
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);

  const resetSelection = useCallback(() => {
    setSelectedPaths(new Set());
    setLastSelectedIndex(null);
  }, []);

  return { selectedPaths, setSelectedPaths, lastSelectedIndex, setLastSelectedIndex, resetSelection };
}

export type PickerSelectionState = ReturnType<typeof usePickerSelectionState>;

interface UsePickerSelectionHandlersInput {
  selection: PickerSelectionState;
  /** Every entry in the listing; select-all covers these. */
  entries: EnvironmentFileEntry[];
  /** The entries in display order; shift-click ranges follow this order. */
  sortedEntries: EnvironmentFileEntry[];
}

/** Click, modifier-click, shift-click, checkbox and select-all handling for a picker listing. */
export function usePickerSelectionHandlers(input: UsePickerSelectionHandlersInput) {
  const { entries, sortedEntries } = input;
  const { lastSelectedIndex, selectedPaths, setLastSelectedIndex, setSelectedPaths } = input.selection;
  const allEntriesSelected = entries.length > 0 && selectedPaths.size === entries.length;

  const selectEntryRange = useCallback((targetIndex: number, additive: boolean) => {
    if (lastSelectedIndex === null || targetIndex < 0 || targetIndex >= sortedEntries.length) {
      return;
    }

    const start = Math.min(lastSelectedIndex, targetIndex);
    const end = Math.max(lastSelectedIndex, targetIndex);
    setSelectedPaths((current) => {
      const next = additive ? new Set(current) : new Set<string>();
      for (let index = start; index <= end; index += 1) {
        const entry = sortedEntries[index];
        if (entry) {
          next.add(entry.relativePath);
        }
      }
      return next;
    });
  }, [lastSelectedIndex, sortedEntries]);

  const handleEntryClick = useCallback((entry: EnvironmentFileEntry, index: number, event: MouseEvent<HTMLDivElement>) => {
    if (event.shiftKey && lastSelectedIndex !== null) {
      selectEntryRange(index, event.metaKey || event.ctrlKey);
    } else if (event.metaKey || event.ctrlKey) {
      setSelectedPaths((current) => togglePath(current, entry.relativePath));
    } else {
      setSelectedPaths(new Set([entry.relativePath]));
    }
    setLastSelectedIndex(index);
  }, [lastSelectedIndex, selectEntryRange]);

  const handleEntryCheckboxClick = useCallback((entry: EnvironmentFileEntry, index: number, event: MouseEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.shiftKey && lastSelectedIndex !== null) {
      selectEntryRange(index, true);
    } else {
      setSelectedPaths((current) => togglePath(current, entry.relativePath));
    }
    setLastSelectedIndex(index);
  }, [lastSelectedIndex, selectEntryRange]);

  const handleToggleSelectAll = useCallback(() => {
    if (allEntriesSelected) {
      setSelectedPaths(new Set());
      return;
    }

    setSelectedPaths(new Set(entries.map((entry) => entry.relativePath)));
  }, [allEntriesSelected, entries]);

  return { allEntriesSelected, handleEntryClick, handleEntryCheckboxClick, handleToggleSelectAll };
}
