// A Google Drive item reference is the file ID, plus the resource key for link-shared items that
// need one, joined into one string so it fits wherever an item ID is stored.

export interface GoogleDriveItemReference {
  itemId: string;
  resourceKey: string | null;
}

const GOOGLE_DRIVE_RESOURCE_KEY_SEPARATOR = "::resourceKey::";

export function encodeGoogleDriveItemReference(itemId: string, resourceKey: string | null): string {
  return resourceKey ? `${itemId}${GOOGLE_DRIVE_RESOURCE_KEY_SEPARATOR}${resourceKey}` : itemId;
}

export function decodeGoogleDriveItemReference(value: string): GoogleDriveItemReference {
  const [itemId, resourceKey] = value.split(GOOGLE_DRIVE_RESOURCE_KEY_SEPARATOR, 2);
  return {
    itemId: itemId ?? value,
    resourceKey: resourceKey?.trim() || null
  };
}

/** The header Drive needs to open a link-shared item by ID; empty when the item has no resource key. */
export function buildGoogleDriveResourceKeyHeader(input: GoogleDriveItemReference): Record<string, string> {
  return input.resourceKey ? { "x-goog-drive-resource-keys": `${input.itemId}/${input.resourceKey}` } : {};
}
