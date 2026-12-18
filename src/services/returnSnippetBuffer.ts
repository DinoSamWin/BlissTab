/** One speculative result, never a displayed-history entry. TTL starts when
 * work starts, so a slow completion cannot make stale context look fresh. */
export class ReturnSnippetBuffer<T> {
  private slot?: { key: string; startedAt: number; pending: Promise<T | undefined> };
  constructor(private readonly ttlMs = 2 * 60_000, private readonly now = Date.now) {}

  prepare(key: string, generate: () => Promise<T>): void {
    if (this.slot?.key === key && this.now() - this.slot.startedAt < this.ttlMs) return;
    const pending = Promise.resolve().then(generate).catch(() => undefined);
    this.slot = { key, startedAt: this.now(), pending };
  }

  take(key: string): Promise<T | undefined> | undefined {
    const slot = this.slot;
    this.slot = undefined;
    if (!slot || slot.key !== key || this.now() - slot.startedAt >= this.ttlMs) return;
    return slot.pending;
  }

  clear(): void { this.slot = undefined; }
}
