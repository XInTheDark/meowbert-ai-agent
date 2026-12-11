import { useEffect, useRef, useState, type ReactNode } from "react";
import { Ellipsis } from "lucide-react";

export interface MemoryMoreAction {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
}

export function MemoryMoreMenu({ actions }: { actions: MemoryMoreAction[] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (actions.length === 0) return null;
  return (
    <div className="memory-menu" ref={rootRef}>
      <button className="icon-btn" type="button" aria-label="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Ellipsis size={18} />
      </button>
      {open ? (
        <div className="memory-menu-list" role="menu">
          {actions.map((action) => (
            <button key={action.label} type="button" role="menuitem" onClick={() => { setOpen(false); action.onSelect(); }}>
              {action.icon}{action.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
