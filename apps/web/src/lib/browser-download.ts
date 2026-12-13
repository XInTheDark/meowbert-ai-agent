// Saves a blob through a temporary link, so the browser shows its normal download.
export function saveBlobAsFile(blob: Blob, filename: string): void {
  const objectUrl = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    window.URL.revokeObjectURL(objectUrl);
  }, 0);
}

export function downloadTextFile(input: { filename: string; mimeType: string; content: string }): void {
  saveBlobAsFile(new Blob([input.content], { type: `${input.mimeType};charset=utf-8` }), input.filename);
}
