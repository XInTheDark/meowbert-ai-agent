import { useId, type ReactNode } from "react";
import { useEscapeToClose } from "../../../components/modals/useEscapeToClose";

export function MemoryDialog(props: { title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  useEscapeToClose(true, props.onClose);
  return (
    <div className="memory-dialog-backdrop" onClick={props.onClose}>
      <div className="memory-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{props.title}</h2>
        {props.children}
      </div>
    </div>
  );
}
