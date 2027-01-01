/**
 * Pure-Node HTTP fetch wrapper with a default timeout via AbortSignal.timeout().
 * Ensures outbound cloud sync, update checks, and social calls never hang indefinitely
 * when offline or connected to a stalled network.
 */
export function fetchWithTimeout(
  input: string | URL | Request,
  init: RequestInit = {},
  timeoutMs = 15000
): Promise<Response> {
  if (init.signal) {
    return fetch(input, init);
  }
  const signal =
    typeof AbortSignal !== 'undefined' && typeof (AbortSignal as any).timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
  return fetch(input, signal ? { ...init, signal } : init);
}
