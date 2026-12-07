import { useCallback, useState } from "react";

export type PickerSortDirection = "asc" | "desc";

/** Column and direction a file picker's listing is sorted by. */
export function usePickerSort<TColumn extends string>(defaultColumn: TColumn) {
  const [sortColumn, setSortColumn] = useState<TColumn>(defaultColumn);
  const [sortDirection, setSortDirection] = useState<PickerSortDirection>("asc");

  const handleSortToggle = useCallback((column: TColumn) => {
    setSortColumn((currentColumn) => {
      if (currentColumn === column) {
        setSortDirection((currentDirection) => currentDirection === "asc" ? "desc" : "asc");
        return currentColumn;
      }

      setSortDirection("asc");
      return column;
    });
  }, []);

  const renderSortIndicator = useCallback((column: TColumn): string => {
    if (sortColumn !== column) {
      return "↕";
    }

    return sortDirection === "asc" ? "↑" : "↓";
  }, [sortColumn, sortDirection]);

  const resetSort = useCallback(() => {
    setSortColumn(defaultColumn);
    setSortDirection("asc");
  }, [defaultColumn]);

  return {
    sortColumn,
    setSortColumn,
    sortDirection,
    setSortDirection,
    handleSortToggle,
    renderSortIndicator,
    resetSort
  };
}

export type PickerSort<TColumn extends string> = ReturnType<typeof usePickerSort<TColumn>>;
