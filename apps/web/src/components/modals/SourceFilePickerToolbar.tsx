import { ArrowUp, Copy, FileSearch, Home, Info, RefreshCw, Search, X, type LucideIcon } from "lucide-react";
import type { WorkspaceSourceSummary } from "../../sources/sourceTypes";
import type { SourcePickerSortColumn } from "./sourceFilePickerEntries";
import { getSourceLookupAriaLabel, getSourceLookupModeTitle, getSourceLookupPlaceholder, isSourcePathOnly } from "./sourcePickerLookup";
import type { SourceAttachFileMode, SourceAttachOptions } from "./useSourceAttachOptions";
import type { SourcePickerListing } from "./useSourcePickerListing";
import type { useSourcePickerNavigation } from "./useSourcePickerNavigation";

function getSourceAttachFileModeMeta(mode: SourceAttachFileMode): { label: string; Icon: LucideIcon } {
  if (mode === "live_sync") {
    return { label: "Live sync", Icon: RefreshCw };
  }

  return { label: "Copy", Icon: Copy };
}

function describeListingLocation(listing: SourcePickerListing, sortColumn: SourcePickerSortColumn): string {
  if (listing.mode === "browse") {
    return listing.currentFolderName;
  }
  if (listing.lookupMode === "path") {
    return "Path result";
  }
  return `Search results in ${listing.currentFolderName}${sortColumn === "relevance" ? ", sorted by relevance" : ""}`;
}

interface SourceFilePickerToolbarProps {
  source: WorkspaceSourceSummary;
  listing: SourcePickerListing;
  navigation: ReturnType<typeof useSourcePickerNavigation>;
  attachOptions: SourceAttachOptions;
  sortColumn: SourcePickerSortColumn;
  isAttaching: boolean;
  isDetailsVisible: boolean;
  onToggleDetails: () => void;
  onClose: () => void;
}

function SourceLookupForm(props: Pick<SourceFilePickerToolbarProps, "source" | "listing" | "navigation">) {
  const { listing, navigation, source } = props;
  const { isLoadingList, lookupMode, searchQuery } = listing;
  const LookupIcon = lookupMode === "path" ? FileSearch : Search;
  const lookupModeTitle = getSourceLookupModeTitle(source.provider, lookupMode);

  return (
    <form onSubmit={navigation.handleSearchSubmit} className="source-file-picker-search-form">
      <div className="chat-tools-search source-file-picker-search" role="search">
        <button
          type="button"
          className={`source-file-picker-lookup-mode-button${lookupMode === "path" ? " active" : ""}`}
          onClick={navigation.handleLookupModeToggle}
          disabled={isSourcePathOnly(source.provider)}
          title={lookupModeTitle}
          aria-label={lookupModeTitle}
          aria-pressed={lookupMode === "path"}
        >
          <LookupIcon size={14} />
        </button>
        <input
          type="text"
          className="chat-tools-search-input"
          placeholder={getSourceLookupPlaceholder(source.provider, lookupMode)}
          value={searchQuery}
          onChange={(event) => listing.setSearchQuery(event.target.value)}
          aria-label={getSourceLookupAriaLabel(source.provider, lookupMode)}
        />
        {searchQuery ? (
          <button
            type="button"
            className="chat-tools-search-clear"
            onClick={navigation.returnToBrowse}
            aria-label="Clear source search"
          >
            <X size={13} />
          </button>
        ) : null}
      </div>
      <button type="submit" className="btn ghost" disabled={isLoadingList}>
        {lookupMode === "path" ? "Find path" : "Search"}
      </button>
      {listing.mode === "search" ? (
        <button type="button" className="btn ghost" onClick={navigation.returnToBrowse} disabled={isLoadingList}>
          Browse
        </button>
      ) : null}
    </form>
  );
}

function SourceAttachModeField(props: Pick<SourceFilePickerToolbarProps, "source" | "attachOptions" | "isAttaching">) {
  const { canUseLiveSync, fileMode, liveFoldersOnly, setFileMode } = props.attachOptions;
  const currentFileMode = getSourceAttachFileModeMeta(fileMode);

  return (
    <label
      className="source-file-picker-mode-field"
      title={canUseLiveSync ? `Choose how the selected ${props.source.name} file should be attached` : `Reconnect ${props.source.name} with write access to enable live sync`}
    >
      <span className="source-file-picker-mode-label">Mode</span>
      <div className="source-file-picker-mode-control">
        <currentFileMode.Icon size={14} className="source-file-picker-mode-icon" />
        <select
          value={fileMode}
          onChange={(event) => setFileMode(event.target.value as SourceAttachFileMode)}
          disabled={props.isAttaching}
          aria-label="Attachment mode"
        >
          <option value="copy" disabled={liveFoldersOnly}>Copy</option>
          <option value="live_sync" disabled={!canUseLiveSync}>
            Live sync
          </option>
        </select>
      </div>
    </label>
  );
}

/** Navigation, lookup, attach mode and panel buttons above the source listing. */
export function SourceFilePickerToolbar(props: SourceFilePickerToolbarProps) {
  const { isDetailsVisible, listing, navigation } = props;

  return (
    <div className="section-head files-toolbar environment-file-picker-toolbar source-file-picker-toolbar">
      <div className="files-toolbar-left source-file-picker-nav">
        <button
          className="btn ghost icon-btn"
          type="button"
          disabled={!navigation.canNavigateUp}
          onClick={navigation.handleNavigateUp}
          title="Up"
        >
          <ArrowUp size={18} />
        </button>
        <button
          className="btn ghost icon-btn"
          type="button"
          disabled={listing.isLoadingList}
          onClick={navigation.handleGoHome}
          title="Source root"
        >
          <Home size={18} />
        </button>
        <div className="files-toolbar-divider" />
        <div className="muted-text source-file-picker-location">
          {describeListingLocation(listing, props.sortColumn)}
        </div>
      </div>

      <div className="files-toolbar-actions row-actions source-file-picker-actions">
        <SourceLookupForm source={props.source} listing={listing} navigation={navigation} />
        {props.attachOptions.supportsLiveSync ? (
          <SourceAttachModeField source={props.source} attachOptions={props.attachOptions} isAttaching={props.isAttaching} />
        ) : null}
        <button
          type="button"
          className={`icon-btn-subtle${isDetailsVisible ? " active" : ""}`}
          onClick={props.onToggleDetails}
          title={isDetailsVisible ? "Hide details" : "Show details"}
          aria-label={isDetailsVisible ? "Hide source details" : "Show source details"}
          aria-pressed={isDetailsVisible}
        >
          <Info size={15} />
        </button>
        <button
          type="button"
          className="icon-btn-subtle"
          onClick={props.onClose}
          title="Close"
          aria-label="Close"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
