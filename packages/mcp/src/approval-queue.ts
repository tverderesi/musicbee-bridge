type Pending<T> = { value: T; expires: number };

export function createApprovalQueue<T>(now: () => number = Date.now, ttlMs = 9.5 * 60_000, limit = 64) {
  const pending = new Map<string, Pending<T>>();
  function discardExpired() {
    for (const [id, entry] of pending) if (entry.expires <= now()) pending.delete(id);
  }
  return {
    save(id: string, value: T) {
      discardExpired();
      if (pending.size >= limit && !pending.has(id)) throw new Error("Approval queue is full.");
      pending.set(id, { value, expires: now() + ttlMs });
    },
    take(id: string) {
      discardExpired();
      const entry = pending.get(id);
      pending.delete(id);
      return entry?.value;
    },
  };
}
