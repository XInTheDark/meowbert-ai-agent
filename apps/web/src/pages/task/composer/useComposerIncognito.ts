import { useEffect, useState } from "react";

/** Whether the next task runs as an incognito chat; it switches off when a workflow or canvas is chosen. */
export function useComposerIncognito(isStandardWorkflow: boolean, isInteractiveCanvasEnabled: boolean) {
  const [incognitoMode, setIncognitoMode] = useState(false);

  useEffect(() => {
    if (!isStandardWorkflow || isInteractiveCanvasEnabled) {
      setIncognitoMode(false);
    }
  }, [isInteractiveCanvasEnabled, isStandardWorkflow]);

  return { incognitoMode, setIncognitoMode };
}
