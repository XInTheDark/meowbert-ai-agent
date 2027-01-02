import { useEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";
import { AntigravityAccountRow } from "./AntigravityAccountRow";
import { accountFamilyStatuses, previewRotation } from "./antigravityRotationPreview";
import { useAccountReorder } from "./useAccountReorder";
import type { useAdminAntigravity } from "./useAdminAntigravity";

const PREVIEW_REFRESH_MS = 30_000;

/** Reset times pass while the panel is open, so the preview re-ranks on a slow clock. */
function usePreviewClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), PREVIEW_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function AntigravityAccountList(props: { state: ReturnType<typeof useAdminAntigravity>; disabled: boolean }) {
  const { state, disabled } = props;
  const { credentials, rotation } = state;
  const now = usePreviewClock();
  const listRef = useRef<HTMLUListElement>(null);
  const byId = new Map(credentials.map((credential) => [credential.id, credential]));
  const reorder = useAccountReorder({
    ids: credentials.map((credential) => credential.id),
    listRef,
    onCommit: (ids) => void state.saveRotation({ credentials: ids.map((id) => byId.get(id)!) })
  });
  const rankings = rotation.enabled ? previewRotation(credentials, rotation, now) : [];
  const isOrdered = rotation.enabled && rotation.strategy === "fixed_order";

  function includeAccount(id: string, included: boolean) {
    void state.saveRotation({
      credentials: credentials.map((credential) => credential.id === id ? { ...credential, rotationIncluded: included } : credential)
    });
  }

  return (
    <ul ref={listRef} className="admin-ai-provider-list" aria-label="Antigravity accounts">
      {reorder.order.map((id, index) => {
        const credential = byId.get(id);
        if (!credential) return null;
        // aria-disabled keeps focus on the handle while a move saves, so arrow keys can be pressed again.
        const handle = isOrdered ? (
          <button type="button" className="btn ghost icon-btn agy-reorder-handle" aria-disabled={disabled}
            title="Drag or use arrow keys to reorder" aria-label={`Move ${credential.label}, position ${index + 1} of ${credentials.length}`}
            {...(disabled ? {} : reorder.handleProps(id))}>
            <GripVertical size={16} /> <span aria-hidden="true">{index + 1}</span>
          </button>
        ) : null;
        return (
          <AntigravityAccountRow
            key={id}
            credential={credential}
            disabled={disabled}
            now={now}
            isDragging={reorder.draggingId === id}
            rotation={rotation.enabled
              ? { families: accountFamilyStatuses(rankings, id), handle, onInclude: includeAccount } : null}
            models={state.modelsById[id]}
            usage={state.usageById[id]}
            onSelect={state.selectCredential}
            onRemove={state.removeCredential}
            onLoadModels={state.loadModels}
            onLoadUsage={state.loadUsage}
          />
        );
      })}
    </ul>
  );
}
