import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// A relative link in a Memory file, resolved against the file's folder, if it names another file.
export function resolveMemoryLink(fromPath: string, href: string, paths: Set<string>): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("/") || href.startsWith("#")) return null;
  const segments = fromPath.split("/").slice(0, -1);
  for (const segment of decodeURIComponent(href.split("#")[0]!).split("/")) {
    if (segment === "..") segments.pop();
    else if (segment && segment !== ".") segments.push(segment);
  }
  const target = segments.join("/");
  return paths.has(target) ? target : null;
}

export function MemoryMarkdown(props: { content: string; path: string; paths: Set<string>; onOpen: (path: string) => void }) {
  return (
    <div className="memory-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            const target = href ? resolveMemoryLink(props.path, href, props.paths) : null;
            if (target) return <button type="button" className="memory-link" onClick={() => props.onOpen(target)}>{children}</button>;
            return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
          }
        }}
      >
        {props.content}
      </ReactMarkdown>
    </div>
  );
}
