import { useEffect, useState } from "react";
import { createConversationScrollController } from "./conversationScrollController";

/** The thread feed's scroll controller; opening another thread pins it to the bottom again. */
export function useThreadScroll(taskId: string) {
  const [threadScroll] = useState(() => createConversationScrollController());

  useEffect(() => {
    threadScroll.followBottom();
  }, [taskId, threadScroll]);

  return threadScroll;
}
