type Sender = (message: Record<string, unknown>) => void;

let sender: Sender | null = null;

/** Where trace lines are sent; the app wires this to the host WebSocket. */
export function setTraceSender(next: Sender | null): void {
  sender = next;
}

/**
 * A step of the detailed trace. Written to `<dir>/mcv-trace.log` by the host
 * when Settings → "Detailed trace log" is enabled.
 */
export function trace(label: string, detail?: unknown): void {
  try {
    sender?.({ type: "debug.trace", label, detail: detail === undefined ? "" : detail });
  } catch {
    /* tracing must never break the app */
  }
}
