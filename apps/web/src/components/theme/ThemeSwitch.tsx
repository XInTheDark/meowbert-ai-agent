import { ChevronDown } from "lucide-react";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCompactViewport } from "../../hooks/useCompactViewport";
import { MobileSheet } from "../mobile/MobileSheet";
import type { ThemeMode } from "../../lib/types";
import { resolveTheme, themeLabel } from "../../lib/theme";
import { ThemeGallery } from "./ThemeGallery";
import { ThemeSample } from "./ThemeSample";

interface ThemeSwitchProps {
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
}

export function ThemeSwitch(props: ThemeSwitchProps) {
  const switchId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const compact = useCompactViewport();
  useDismissOnOutsideInteraction(open, rootRef, popoverRef, () => setOpen(false));

  const gallery = (
    <div className="theme-popover" ref={popoverRef} role="dialog" aria-labelledby={`${switchId}-label`}>
      <ThemeGallery themeMode={props.themeMode} setThemeMode={props.setThemeMode} />
    </div>
  );

  return (
    <div className="theme-switch" ref={rootRef}>
      <span className="theme-switch-label" id={`${switchId}-label`}>Theme</span>
      <button
        type="button"
        className="theme-switch-trigger"
        aria-labelledby={`${switchId}-label ${switchId}-value`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <ThemeSample theme={resolveTheme(props.themeMode)} size="chip" />
        <span className="theme-switch-trigger-text" id={`${switchId}-value`}>{themeLabel(props.themeMode)}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>

      {open && compact ? <MobileSheet label="Theme" onClose={() => setOpen(false)}>{gallery}</MobileSheet> : null}
      {open && !compact ? createPortal(gallery, document.body) : null}
    </div>
  );
}

function useDismissOnOutsideInteraction(
  open: boolean,
  rootRef: RefObject<HTMLElement | null>,
  popoverRef: RefObject<HTMLElement | null>,
  onDismiss: () => void
): void {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent): void {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !popoverRef.current?.contains(target)) dismissRef.current();
    }
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") dismissRef.current();
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, rootRef, popoverRef]);
}
