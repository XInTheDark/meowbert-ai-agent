import { type JSX, Suspense, useEffect, useRef, useState } from "react";
import { CodeBlockFrame } from "./CodeBlockFrame";
import { renderMermaidSvg } from "../../lib/mermaid";
import { isThemeDark } from "../../lib/theme";

function MermaidDiagramLoading(): JSX.Element {
  return (
    <CodeBlockFrame className="mermaid-diagram-block" label="Mermaid" copyText="" copyNoun="source">
      <div className="mermaid-diagram-content">
        <div className="mermaid-diagram-loading" />
      </div>
    </CodeBlockFrame>
  );
}

export function MermaidDiagram(props: { source: string }): JSX.Element {
  return (
    <Suspense fallback={<MermaidDiagramLoading />}>
      <MermaidDiagramInner source={props.source} />
    </Suspense>
  );
}

function MermaidDiagramInner(props: { source: string }): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const themeId = document.documentElement.getAttribute("data-theme") ?? "";
    void renderMermaidSvg(props.source, isThemeDark(themeId) ? "dark" : "default").then(
      (renderedSvg) => {
        if (!cancelled) {
          setSvg(renderedSvg);
          setError(null);
        }
      },
      (err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to render diagram");
          setSvg(null);
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [props.source]);

  return (
    <CodeBlockFrame className="mermaid-diagram-block" label="Mermaid" copyText={props.source} copyNoun="source">
      <div className="mermaid-diagram-content" ref={containerRef}>
        {svg ? (
          <div dangerouslySetInnerHTML={{ __html: svg }} />
        ) : error ? (
          <div className="mermaid-diagram-error">
            <pre className="mermaid-diagram-error-source">{props.source}</pre>
            <span className="mermaid-diagram-error-message">{error}</span>
          </div>
        ) : (
          <div className="mermaid-diagram-loading" />
        )}
      </div>
    </CodeBlockFrame>
  );
}
