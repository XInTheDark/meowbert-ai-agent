import { useCallback, useEffect, useState } from "react";
import { copyTextToClipboard } from "../lib/clipboard";

/** Copies text and reports `copied` for a moment afterwards, so a button can show a check mark. */
export function useCopyFeedback(resetAfterMs = 1400): { copied: boolean; copy: (text: string) => Promise<void> } {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return undefined;
    }
    const timeoutId = window.setTimeout(() => setCopied(false), resetAfterMs);
    return () => window.clearTimeout(timeoutId);
  }, [copied, resetAfterMs]);

  const copy = useCallback(async (text: string) => {
    setCopied(await copyTextToClipboard(text));
  }, []);

  return { copied, copy };
}
