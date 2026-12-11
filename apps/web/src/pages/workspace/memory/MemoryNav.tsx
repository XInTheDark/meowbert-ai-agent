import { ArrowRight, Building2, FileText, FolderOpen, List, Pin, Search } from "lucide-react";
import type { MemoryFileEntry } from "@meowbert/shared/memory-history-types";
import { lookupFileRows, MEMORY_MAIN_FILE } from "./memoryNavItems";

export type MemorySelection = { type: "file"; path: string } | { type: "records" };

interface MemoryNavProps {
  files: MemoryFileEntry[];
  filesNote: string | null;
  pinnedCount: number;
  otherCount: number;
  selection: MemorySelection;
  filter: string;
  onFilterChange: (value: string) => void;
  onSelect: (selection: MemorySelection) => void;
  // Set in a Project: the workspace's Memory loads there too.
  onOpenWorkspace: (() => void) | null;
}

function NavButton(props: { active?: boolean; depth?: number; onClick: () => void; children: React.ReactNode; count?: number | null }) {
  return (
    <button type="button" className={`memory-nav-item${props.active ? " active" : ""}`} aria-current={props.active ? "true" : undefined}
      style={props.depth ? { paddingLeft: `${0.6 + props.depth * 1.4}rem` } : undefined} onClick={props.onClick}>
      {props.children}
      {props.count !== undefined && props.count !== null ? <span className="memory-nav-end">{props.count}</span> : null}
    </button>
  );
}

export function MemoryNav(props: MemoryNavProps) {
  const selectedPath = props.selection.type === "file" ? props.selection.path : null;
  const main = props.files.find((file) => file.path === MEMORY_MAIN_FILE);
  const openFile = (path: string) => props.onSelect({ type: "file", path });
  const openRecords = () => props.onSelect({ type: "records" });

  return (
    <nav className="memory-nav" aria-label="Memory contents">
      <label className="memory-search">
        <Search size={15} aria-hidden="true" />
        <input type="search" value={props.filter} placeholder="Filter files and records" aria-label="Filter files and records"
          onChange={(event) => props.onFilterChange(event.target.value)} />
      </label>
      <p className="memory-nav-group">Loaded into every task</p>
      {main ? <NavButton active={selectedPath === main.path} onClick={() => openFile(main.path)}><FileText size={15} />{main.path}</NavButton> : null}
      <NavButton active={props.selection.type === "records"} onClick={openRecords} count={props.pinnedCount}><Pin size={15} />Pinned records</NavButton>
      {props.onOpenWorkspace ? (
        <NavButton onClick={props.onOpenWorkspace}><Building2 size={15} />Workspace memory<span className="memory-nav-end"><ArrowRight size={14} /></span></NavButton>
      ) : null}
      <p className="memory-nav-group">Looked up when needed</p>
      {lookupFileRows(props.files, props.filter).map((row) => row.type === "folder" ? (
        <p key={`folder:${row.path}`} className="memory-nav-folder" style={{ paddingLeft: `${0.6 + row.depth * 1.4}rem` }}><FolderOpen size={15} />{row.name}</p>
      ) : (
        <NavButton key={row.path} active={selectedPath === row.path} depth={row.depth} onClick={() => openFile(row.path)}><FileText size={15} />{row.name}</NavButton>
      ))}
      <NavButton active={false} onClick={openRecords} count={props.otherCount}><List size={15} />Other records</NavButton>
      {props.filesNote ? <p className="memory-nav-note">{props.filesNote}</p> : null}
    </nav>
  );
}
