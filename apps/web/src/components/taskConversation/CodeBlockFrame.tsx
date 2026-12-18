import type { JSX } from "react";
import type { ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { useCopyFeedback } from "../../hooks/useCopyFeedback";

/**
 * The frame of a code-like block in a message: a toolbar with the block's label, a copy button and
 * any extra actions, above the block's body.
 */
export function CodeBlockFrame(props: {
  className?: string;
  label: string | null;
  copyText: string;
  copyNoun: "code" | "source";
  actions?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  const { copied, copy } = useCopyFeedback();
  return (
    <div className={`markdown-code-block${props.className ? ` ${props.className}` : ""}`}>
      <div className="markdown-code-toolbar">
        {props.label ? <span className="markdown-code-language">{props.label}</span> : <span />}
        <div className="markdown-code-actions">
          <button
            type="button"
            className="markdown-code-action"
            title={copied ? "Copied" : `Copy ${props.copyNoun}`}
            aria-label={copied ? `Copied ${props.copyNoun}` : `Copy ${props.copyNoun}`}
            onClick={() => void copy(props.copyText)}
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          </button>
          {props.actions}
        </div>
      </div>
      {props.children}
    </div>
  );
}
