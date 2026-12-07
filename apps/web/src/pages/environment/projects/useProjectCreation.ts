import { useRef, useState } from "react";

/** Creates a project from a typed name, ignoring repeat submits while one request is in flight. */
export function useProjectCreation(createProject: (name: string) => Promise<unknown>) {
  const [draftName, setDraftName] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef<Promise<unknown> | null>(null);

  async function submit(): Promise<boolean> {
    const name = draftName.trim();
    if (!name || inFlightRef.current) return false;
    setError(null);
    setIsCreating(true);
    const request = createProject(name);
    inFlightRef.current = request;
    try {
      await request;
      setDraftName("");
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      if (inFlightRef.current === request) inFlightRef.current = null;
      setIsCreating(false);
    }
  }

  return { draftName, setDraftName, isCreating, error, setError, submit };
}
