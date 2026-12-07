import type { ExplicitTheme } from "../../lib/theme";

/**
 * A miniature of the app painted with a theme's real tokens: sidebar, a reply in the reading font,
 * and the composer with its main button. `data-theme` scopes the palette to this element.
 */
export function ThemeSample(props: { theme: ExplicitTheme; size?: "card" | "chip" }) {
  if (props.size === "chip") {
    return <span className="theme-sample chip" data-theme={props.theme} aria-hidden="true"><i /><i /></span>;
  }

  return (
    <span className="theme-sample" data-theme={props.theme} aria-hidden="true">
      <span className="theme-sample-sidebar"><i /><i /><i /></span>
      <span className="theme-sample-main">
        <span className="theme-sample-text">Aa</span>
        <span className="theme-sample-line" />
        <span className="theme-sample-composer"><span className="theme-sample-send" /></span>
      </span>
    </span>
  );
}
