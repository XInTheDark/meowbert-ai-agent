import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { fetchTaskInlineFileTicket } from "../../../lib/taskInlineFiles";

// Inline artifact tickets last 8 hours on the server; renew before then so
// artifacts that arrive late in a long session still load.
const INLINE_FILE_TICKET_RENEW_MS = 7 * 60 * 60 * 1000;

/** The ticket that lets the page load the task's files inline, fetched per task and renewed before it expires. */
export function useTaskInlineFileTicket(input: {
  taskId: string;
  token: string | null;
  activeTaskIdRef: MutableRefObject<string>;
}): string | null {
  const { taskId, token, activeTaskIdRef } = input;
  const [inlineFileTicket, setInlineFileTicket] = useState<string | null>(null);
  const [inlineFileTicketRenewal, setInlineFileTicketRenewal] = useState(0);
  const inlineFileTicketRequestIdRef = useRef(0);

  useEffect(() => {
    inlineFileTicketRequestIdRef.current += 1;
    setInlineFileTicket(null);
  }, [taskId]);

  useEffect(() => {
    if (!taskId || !token) {
      setInlineFileTicket(null);
      return;
    }

    const requestId = inlineFileTicketRequestIdRef.current + 1;
    inlineFileTicketRequestIdRef.current = requestId;
    const isCurrent = () => inlineFileTicketRequestIdRef.current === requestId && activeTaskIdRef.current === taskId;

    void fetchTaskInlineFileTicket(taskId, token)
      .then((ticket) => {
        if (!isCurrent()) {
          return;
        }
        setInlineFileTicket(ticket);
      })
      .catch((err) => {
        if (!isCurrent()) {
          return;
        }
        console.error(err);
        setInlineFileTicket(null);
      });
  }, [activeTaskIdRef, inlineFileTicketRenewal, taskId, token]);

  useEffect(() => {
    if (!taskId || !token) {
      return;
    }
    const timer = window.setInterval(() => setInlineFileTicketRenewal((value) => value + 1), INLINE_FILE_TICKET_RENEW_MS);
    return () => window.clearInterval(timer);
  }, [taskId, token]);

  return inlineFileTicket;
}
