import { NavLink } from "react-router-dom";
import { Cable, Keyboard, LogOut, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { ThemeSwitch } from "../theme/ThemeSwitch";
import { ThemeMode, UserProfile } from "../../lib/types";
import { SidebarMenu } from "./SidebarMenu";
import type { NavItem } from "./SidebarNavItem";
import type { PlatformCapabilities, ServerProfile } from "../../desktop/platform";

interface SidebarAccountMenuProps {
  user: UserProfile | null;
  activeWorkspaceId: string | null;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  workspaceMenuItems: NavItem[];
  accountMenuItems: NavItem[];
  capabilities: PlatformCapabilities;
  activeServerProfile: ServerProfile | null;
  onLogout: () => void;
  onMobileClose: () => void;
}

export function accountInitials(displayName?: string | null, email?: string | null): string {
  const source = displayName?.trim() || email?.split("@")[0] || "";
  const words = source.split(/[\s._-]+/).filter(Boolean);
  if (words.length === 0) {
    return "?";
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

function MenuLink(props: { to: string; icon: LucideIcon; label: string; onSelect: () => void }) {
  const Icon = props.icon;
  return (
    <NavLink to={props.to} className="sidebar-menu-item" role="menuitem" onClick={props.onSelect}>
      <Icon size={15} />
      <span>{props.label}</span>
    </NavLink>
  );
}

export function SidebarAccountMenu(props: SidebarAccountMenuProps) {
  const { user, capabilities, activeServerProfile, onMobileClose } = props;
  const name = user?.display_name || "User";

  return (
    <SidebarMenu
      label={user?.display_name || user?.email || "Account"}
      triggerClassName="sidebar-account-trigger"
      trigger={
        <>
          <span className="sidebar-avatar" aria-hidden="true">
            {accountInitials(user?.display_name, user?.email)}
          </span>
          <span className="sidebar-account-identity">
            <strong>{name}</strong>
            <span className="muted-text">{user?.email}</span>
          </span>
        </>
      }
    >
      {(close) => {
        const select = () => {
          close();
          onMobileClose();
        };
        return (
          <>
            <div className="sidebar-menu-header">
              <strong>{name}</strong>
              <span className="muted-text">{user?.email}</span>
            </div>

            <div className="sidebar-menu-theme">
              <ThemeSwitch themeMode={props.themeMode} setThemeMode={props.setThemeMode} />
            </div>

            <div className="sidebar-menu-group" role="group" aria-label="Workspace">
              {props.workspaceMenuItems.map((item) => (
                <MenuLink key={item.to} to={item.to} icon={item.icon} label={item.label} onSelect={select} />
              ))}
            </div>

            <div className="sidebar-menu-group" role="group" aria-label="Account">
              <MenuLink to={`/app/${props.activeWorkspaceId}/preferences`} icon={SlidersHorizontal} label="Preferences" onSelect={select} />
              {props.accountMenuItems.map((item) => (
                <MenuLink key={item.to} to={item.to} icon={item.icon} label={item.label} onSelect={select} />
              ))}
              {capabilities.supportsServerProfiles ? (
                <MenuLink to="/servers" icon={Cable} onSelect={select}
                  label={activeServerProfile ? `Server: ${activeServerProfile.label}` : "Choose Server"} />
              ) : null}
              {capabilities.isDesktop ? (
                <MenuLink to="/desktop/preferences" icon={Keyboard} label="Desktop Preferences" onSelect={select} />
              ) : null}
            </div>

            <div className="sidebar-menu-group">
              <button
                type="button"
                className="sidebar-menu-item danger"
                role="menuitem"
                onClick={() => {
                  select();
                  props.onLogout();
                }}
              >
                <LogOut size={15} />
                <span>Log out</span>
              </button>
            </div>
          </>
        );
      }}
    </SidebarMenu>
  );
}
