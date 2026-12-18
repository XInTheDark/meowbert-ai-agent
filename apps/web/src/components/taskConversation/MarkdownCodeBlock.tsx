import { type JSX, useState } from "react";
import { WrapText } from "lucide-react";
import { CodeBlockFrame } from "./CodeBlockFrame";
import { getCodeLanguageLabel, normalizeCodeLanguage } from "./markdownCodeLanguages";
import { useHighlightedCode } from "./useHighlightedCode";

export function MarkdownCodeBlock(props: {
  language?: string | null;
  source: string;
}): JSX.Element {
  const [isWrapped, setIsWrapped] = useState(false);
  const language = normalizeCodeLanguage(props.language);
  const highlightedHtml = useHighlightedCode(props.source, language);

  const wrapToggle = (
    <button
      type="button"
      className={`markdown-code-action${isWrapped ? " active" : ""}`}
      title={isWrapped ? "Disable text wrapping" : "Wrap text"}
      aria-label={isWrapped ? "Disable text wrapping" : "Wrap text"}
      aria-pressed={isWrapped}
      onClick={() => setIsWrapped((current) => !current)}
    >
      <WrapText size={14} aria-hidden="true" />
    </button>
  );

  return (
    <CodeBlockFrame
      className={isWrapped ? "is-wrapped" : undefined}
      label={getCodeLanguageLabel(props.language)}
      copyText={props.source}
      copyNoun="code"
      actions={wrapToggle}
    >
      <pre className="markdown-code-pre">
        {highlightedHtml ? (
          <code className="markdown-code hljs" dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
        ) : (
          <code className="markdown-code">{props.source}</code>
        )}
      </pre>
    </CodeBlockFrame>
  );
}
