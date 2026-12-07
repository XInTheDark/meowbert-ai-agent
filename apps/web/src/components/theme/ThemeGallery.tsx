import { Check, Monitor, Moon, Sun } from "lucide-react";
import type { ThemeMode } from "../../lib/types";
import { isThemeDark, resolveTheme, THEME_FAMILIES, THEME_GROUPS, type ExplicitTheme, type ThemeFamily } from "../../lib/theme";
import { ThemeSample } from "./ThemeSample";

interface ThemeGalleryProps {
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
}

/** Every theme family grouped by purpose. Picking one applies it at once so themes can be compared. */
export function ThemeGallery(props: ThemeGalleryProps) {
  const wantsDark = isThemeDark(resolveTheme(props.themeMode));
  return (
    <div className="theme-gallery">
      <button
        type="button"
        className={`theme-system-option${props.themeMode === "system" ? " selected" : ""}`}
        aria-pressed={props.themeMode === "system"}
        onClick={() => props.setThemeMode("system")}
      >
        <Monitor size={15} aria-hidden="true" />
        <span>Match this device</span>
        {props.themeMode === "system" ? <Check size={15} aria-hidden="true" /> : null}
      </button>
      {THEME_GROUPS.map((group) => (
        <section className="theme-gallery-group" key={group} aria-label={group}>
          <h3>{group}</h3>
          <div className="theme-gallery-grid">
            {THEME_FAMILIES.filter((family) => family.group === group).map((family) => (
              <ThemeFamilyCard key={family.id} family={family} themeMode={props.themeMode} wantsDark={wantsDark}
                setThemeMode={props.setThemeMode} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function ThemeFamilyCard(props: {
  family: ThemeFamily;
  themeMode: ThemeMode;
  wantsDark: boolean;
  setThemeMode: (mode: ThemeMode) => void;
}) {
  const { family } = props;
  const selected = props.themeMode === family.light || props.themeMode === family.dark;
  const preferred = (props.wantsDark ? family.dark ?? family.light : family.light ?? family.dark) as ExplicitTheme;
  const shown = selected ? (props.themeMode as ExplicitTheme) : preferred;

  return (
    <div className={`theme-card${selected ? " selected" : ""}`}>
      <button type="button" className="theme-card-main" aria-pressed={selected} onClick={() => props.setThemeMode(shown)}>
        <ThemeSample theme={shown} />
        <span className="theme-card-copy">
          <strong>{family.label}</strong>
          <span>{family.description}</span>
        </span>
      </button>
      {family.light && family.dark ? (
        <span className="theme-card-modes" role="group" aria-label={`${family.label} mode`}>
          <ThemeModeButton theme={family.light} label="Light" active={props.themeMode === family.light} onPick={props.setThemeMode} />
          <ThemeModeButton theme={family.dark} label="Dark" active={props.themeMode === family.dark} onPick={props.setThemeMode} />
        </span>
      ) : null}
    </div>
  );
}

function ThemeModeButton(props: { theme: ExplicitTheme; label: "Light" | "Dark"; active: boolean; onPick: (mode: ThemeMode) => void }) {
  const Icon = props.label === "Light" ? Sun : Moon;
  return (
    <button
      type="button"
      className={props.active ? "active" : ""}
      aria-pressed={props.active}
      aria-label={props.label}
      title={props.label}
      onClick={() => props.onPick(props.theme)}
    >
      <Icon size={13} aria-hidden="true" />
    </button>
  );
}
