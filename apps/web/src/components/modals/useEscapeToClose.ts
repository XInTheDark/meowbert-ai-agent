import { useEffect } from "react";

/** Closes an open modal on Escape, unless a nested dialog is handling keys (`isBlocked`). */
export function useEscapeToClose(isOpen: boolean, onClose: () => void, isBlocked = false): void {
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isBlocked) {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isBlocked, isOpen, onClose]);
}
