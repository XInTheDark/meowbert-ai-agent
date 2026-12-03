import type { ReactNode } from "react";

interface SettingToggleProps {
  label: string;
  description?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

/** One on/off setting: its name and explanation on the left, a switch on the right. */
export function SettingToggle(props: SettingToggleProps) {
  return (
    <label className="setting-toggle">
      <span className="setting-toggle-copy">
        <strong>{props.label}</strong>
        {props.description ? <span className="hint-text">{props.description}</span> : null}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.checked)}
      />
    </label>
  );
}
