import { unavailable } from './provider-error';

export class JsonTransport {
  private active = 0;

  constructor(
    private readonly fetcher: typeof fetch = fetch,
    private readonly timeoutMs = 5_000,
    private readonly maxBytes = 2_000_000,
  ) {}

  async request(url: URL, init: RequestInit = {}): Promise<unknown> {
    if (this.active >= 8) {
      throw unavailable();
    }
    this.active++;
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), this.timeoutMs);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await this.fetcher(url, {
        ...init,
        signal: abort.signal,
        redirect: 'error',
      });
      if (
        !response.ok ||
        !response.body ||
        Number(response.headers.get('content-length')) > this.maxBytes
      ) {
        throw unavailable();
      }
      reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) {
          break;
        }
        length += chunk.value.byteLength;
        if (length > this.maxBytes) {
          throw unavailable();
        }
        chunks.push(chunk.value);
      }
      return JSON.parse(Buffer.concat(chunks, length).toString('utf8')) as unknown;
    } catch {
      throw unavailable();
    } finally {
      clearTimeout(timeout);
      abort.abort();
      await reader?.cancel().catch(() => undefined);
      this.active--;
    }
  }
}
