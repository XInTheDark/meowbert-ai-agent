import { useEffect, useState } from "react";
import type { PlatformAdapter } from "../../desktop/platform";

/** Refocuses the composer each time the Quick Agent window is summoned, and closes it on Escape. */
export function useQuickAgentWindow(platform: PlatformAdapter): number {
  const [focusToken, setFocusToken] = useState(1);

  useEffect(() => platform.onQuickAgentActivated(() => setFocusToken((current) => current + 1)), [platform]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        void platform.closeQuickAgent();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [platform]);

  return focusToken;
}
