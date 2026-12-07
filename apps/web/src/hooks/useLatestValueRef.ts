import { useEffect, useRef, type MutableRefObject } from "react";

/**
 * A ref that holds the value from the latest committed render, for callbacks and async work that must
 * read the current value without being recreated when it changes.
 */
export function useLatestValueRef<T>(value: T): MutableRefObject<T> {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}
