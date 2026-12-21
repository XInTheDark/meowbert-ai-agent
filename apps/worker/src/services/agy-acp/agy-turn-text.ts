/**
 * The text agy writes in chat during one prompt. Only what follows its last tool call is kept: that
 * is what the prompt ended on, while text before a tool call is narration.
 */
export class AgyTurnText {
  private chunks: string[] = [];

  reset(): void {
    this.chunks = [];
  }

  /** Feeds one ACP `session/update` payload. */
  noteUpdate(update: Record<string, unknown>): void {
    if (update.sessionUpdate === "tool_call") {
      this.chunks = [];
      return;
    }
    if (update.sessionUpdate !== "agent_message_chunk") return;
    const content = update.content as { type?: unknown; text?: unknown } | undefined;
    if (content?.type === "text" && typeof content.text === "string") this.chunks.push(content.text);
  }

  read(): string {
    return this.chunks.join("").trim();
  }
}
