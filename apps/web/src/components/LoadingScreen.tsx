import { BrandMark } from "../lib/brand";
import { InlineProgressBar } from "./InlineProgressBar";

export function LoadingScreen(props: { label: string }) {
  return (
    <main className="loading-screen" aria-busy="true" aria-live="polite">
      <div className="loading-screen-card">
        <div className="loading-mark-wrap">
          <BrandMark className="loading-mark" title="Meowbert" themeAware />
        </div>
        <div className="loading-screen-bar">
          <InlineProgressBar delayMs={0} />
        </div>
        <p className="loading-screen-label">{props.label}</p>
      </div>
    </main>
  );
}
