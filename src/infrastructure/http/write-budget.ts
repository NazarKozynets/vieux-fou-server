/** Per-process admission control, not a distributed quota or authentication mechanism. */
export class WriteBudget {
  private expires = 0;
  private total = 0;
  private readonly clients = new Map<string, number>();

  constructor(
    private readonly perClient: number,
    private readonly now: () => number = Date.now,
    private readonly aggregate: number = perClient * 10,
    private readonly maxClients = 4096,
  ) {}

  /** Returns zero when admitted, otherwise the seconds until this window ends. */
  consume(client: string): number {
    if (this.perClient === 0) {
      return 0;
    }
    const now = this.now();
    if (now >= this.expires) {
      this.expires = now + 60_000;
      this.total = 0;
      this.clients.clear();
    }
    const count = this.clients.get(client) ?? 0;
    // Bound both write volume and the limiter's own memory under many source addresses.
    if (
      count >= this.perClient ||
      this.total >= this.aggregate ||
      (!this.clients.has(client) && this.clients.size >= this.maxClients)
    ) {
      return Math.max(1, Math.ceil((this.expires - now) / 1000));
    }
    this.clients.set(client, count + 1);
    this.total++;
    return 0;
  }
}
