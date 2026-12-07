import { useEffect, useState } from "react";

/** Whether the mobile task topbar is collapsed; it always shows outside the mobile layout. */
export function useConversationTopbar(isMobileViewport: boolean) {
  const [topbarCollapsed, setTopbarCollapsed] = useState(false);

  useEffect(() => {
    if (isMobileViewport) {
      return;
    }

    setTopbarCollapsed(false);
  }, [isMobileViewport]);

  return { topbarCollapsed, setTopbarCollapsed };
}
