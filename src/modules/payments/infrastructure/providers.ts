import { createHash, timingSafeEqual, verify } from 'node:crypto';
import { BusinessError } from '../../../shared/domain/business-error';
import type { PaymentGateway } from '../application/payment-ports';
import type { PaymentEvent, PaymentRecord, PaymentStatus } from '../domain/payment';
import type { PaymentConfig } from './payment-config';
import { StatusPoller } from './status-poller';
import { CallbackLookups } from './callback-lookups';

type JsonObject = Record<string, unknown>;
const monoDefaultValidityMs = 24 * 60 * 60 * 1000;
function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BusinessError('validation', 'Invalid provider response');
  }
  return value as JsonObject;
}

function identifier(value: unknown): string {
  if (
    (typeof value !== 'string' && typeof value !== 'number') ||
    !/^[\w.-]{1,128}$/.test(String(value))
  ) {
    throw new BusinessError('validation', 'Invalid payment identifier');
  }
  return String(value);
}

function timestamp(value: unknown): number {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return 0;
  }
  const result = /^\d+$/.test(String(value)) ? Number(value) : Date.parse(String(value));
  return Number.isSafeInteger(result) && result >= 0 ? result : 0;
}

function decimalMinor(value: unknown): number {
  const text = String(value);
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw new BusinessError('validation', 'Invalid payment amount');
  }
  const [whole, decimal = ''] = text.split('.');
  const amount = Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new BusinessError('validation', 'Invalid payment amount');
  }
  return amount;
}

async function responseJson(response: Response): Promise<JsonObject> {
  if (!response.ok) {
    throw new Error('Payment provider unavailable');
  }
  // Do not propagate provider response bodies: they can contain credentials or card details.
  return object(await response.json());
}

export function verifyMonoSignature(
  raw: Uint8Array,
  signature: string,
  publicKey: string,
): boolean {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(signature) || signature.length > 256) {
    return false;
  }
  try {
    return verify('sha256', raw, publicKey, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

export class MonobankGateway implements PaymentGateway {
  readonly provider = 'monobank';
  readonly available: boolean;
  private cachedKey?: { pem: string; expires: number };
  private keyFetch?: Promise<string>;
  private nextKeyAttempt = 0;
  private readonly polls = new StatusPoller();
  private readonly callbackLookups = new CallbackLookups();

  constructor(
    private readonly config: PaymentConfig,
    private readonly http: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {
    this.available = Boolean(config.monobankToken && config.secureUrls);
  }

  async create(input: { reference: string; amount: number }) {
    const result = await responseJson(
      await this.http('https://api.monobank.ua/api/merchant/invoice/create', {
        method: 'POST',
        headers: { 'X-Token': this.config.monobankToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: input.amount,
          ccy: 980,
          merchantPaymInfo: { reference: input.reference, destination: 'VIEUX FOU order' },
          redirectUrl: this.config.returnUrl,
          webHookUrl: `${this.config.publicApiUrl}/payments/webhooks/monobank`,
          paymentType: 'debit',
        }),
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      }),
    );
    const providerId = identifier(result.invoiceId);
    const url = new URL(String(result.pageUrl));
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'pay.mbnk.biz' ||
      url.username ||
      url.password
    ) {
      throw new Error('Invalid bank checkout address');
    }
    return { providerId, checkout: { kind: 'redirect' as const, url: url.toString() } };
  }

  async status(record: PaymentRecord): Promise<PaymentEvent | undefined> {
    if (!record.providerId) {
      return undefined;
    }
    return this.polls.run(record.orderId, () => this.readInvoice(record.providerId!));
  }

  private async readInvoice(providerId: string): Promise<PaymentEvent> {
    const result = await responseJson(
      await this.http(
        `https://api.monobank.ua/api/merchant/invoice/status?invoiceId=${encodeURIComponent(providerId)}`,
        {
          headers: { 'X-Token': this.config.monobankToken },
          signal: AbortSignal.timeout(10000),
          redirect: 'error',
        },
      ),
    );
    const event = this.event(result);
    // Our debit requests omit validity and use the bank's documented 24-hour default.
    // Use the authenticated bank creation time, never the local order timestamp.
    const created =
      typeof result.createdDate === 'string' &&
      /T.*(?:Z|[+-]\d{2}:\d{2})$/u.test(result.createdDate)
        ? Date.parse(result.createdDate)
        : NaN;
    const deadline = new Date(created + monoDefaultValidityMs);
    if (Number.isFinite(deadline.getTime())) {
      event.expiresAt = deadline.toISOString();
    }
    // The debit API reports unpaid expiration after the invoice's validity ends.
    // A positive final amount or an uncorroborated failure requires reconciliation.
    const confirmedExpiry =
      result.finalAmount === 0 ||
      (result.finalAmount === undefined && event.providerTime >= deadline.getTime());
    if (event.status === 'expired' && event.providerTime > 0 && confirmedExpiry) {
      return { ...event, closedUnpaid: true };
    }
    return event;
  }

  async verifyWebhook(input: { raw?: Uint8Array; signature: string }): Promise<PaymentEvent> {
    if (
      !this.available ||
      !input.raw ||
      input.raw.length > 16384 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(input.signature) ||
      input.signature.length > 256
    ) {
      throw new BusinessError('validation', 'Invalid payment callback');
    }
    let valid = verifyMonoSignature(input.raw, input.signature, await this.publicKey());
    if (!valid) {
      valid = verifyMonoSignature(input.raw, input.signature, await this.publicKey(true));
    }
    if (!valid) {
      throw new BusinessError('validation', 'Invalid payment signature');
    }
    let payload: unknown;
    try {
      payload = JSON.parse(Buffer.from(input.raw).toString('utf8'));
    } catch {
      throw new BusinessError('validation', 'Invalid payment callback');
    }
    const signed = this.event(object(payload));
    // Signature authenticity alone does not establish that an invoice belongs to this merchant.
    const replayKey = `${signed.providerId}:${createHash('sha256').update(input.raw).digest('hex')}`;
    const authoritative = await this.callbackLookups.run(replayKey, () =>
      this.readInvoice(signed.providerId),
    );
    if (
      authoritative.providerId !== signed.providerId ||
      authoritative.reference !== signed.reference ||
      authoritative.amount !== signed.amount ||
      authoritative.currency !== signed.currency
    ) {
      throw new BusinessError('validation', 'Payment callback merchant invoice mismatch');
    }
    return authoritative;
  }

  private async publicKey(refresh = false): Promise<string> {
    const now = this.now();
    if (this.keyFetch) {
      return this.keyFetch;
    }
    if (
      this.cachedKey &&
      ((!refresh && this.cachedKey.expires > now) || now < this.nextKeyAttempt)
    ) {
      return this.cachedKey.pem;
    }
    if (now < this.nextKeyAttempt) {
      throw new Error('Bank verification key temporarily unavailable');
    }
    this.nextKeyAttempt = now + 60000;
    this.keyFetch = this.fetchKey();
    try {
      return await this.keyFetch;
    } finally {
      this.keyFetch = undefined;
    }
  }

  private async fetchKey(): Promise<string> {
    const result = await responseJson(
      await this.http('https://api.monobank.ua/api/merchant/pubkey', {
        headers: { 'X-Token': this.config.monobankToken },
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      }),
    );
    if (typeof result.key !== 'string' || result.key.length > 4096) {
      throw new Error('Invalid bank verification key');
    }
    const pem = Buffer.from(result.key, 'base64').toString('utf8');
    this.cachedKey = { pem, expires: this.now() + 3600000 };
    return pem;
  }

  private event(payload: JsonObject): PaymentEvent {
    const amount = payload.amount;
    if (
      !Number.isSafeInteger(amount) ||
      Number(amount) <= 0 ||
      payload.ccy !== 980 ||
      (payload.status === 'success' &&
        payload.finalAmount !== undefined &&
        payload.finalAmount !== amount)
    ) {
      throw new BusinessError('validation', 'Invalid payment amount or currency');
    }
    const statuses: Record<string, PaymentStatus> = {
      created: 'pending',
      processing: 'pending',
      hold: 'pending',
      success: 'paid',
      failure: 'failed',
      expired: 'expired',
      reversed: 'reversed',
    };
    const status = statuses[String(payload.status)];
    if (!status) {
      throw new BusinessError('validation', 'Unsupported payment status');
    }
    return {
      provider: this.provider,
      reference: identifier(payload.reference),
      providerId: identifier(payload.invoiceId),
      amount: Number(amount),
      currency: 'UAH',
      status: status as PaymentEvent['status'],
      providerTime: timestamp(payload.modifiedDate),
    };
  }
}

export class LiqPayGateway implements PaymentGateway {
  readonly provider = 'liqpay';
  readonly available: boolean;
  private readonly polls = new StatusPoller();
  private readonly callbackLookups = new CallbackLookups();

  constructor(
    private readonly config: PaymentConfig,
    private readonly http: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {
    this.available = Boolean(
      config.liqpayPublicKey && config.liqpayPrivateKey && config.secureUrls,
    );
  }

  async create(input: { reference: string; amount: number }) {
    const expiresAt = new Date(
      Math.floor(this.now() / 1000) * 1000 + 24 * 60 * 60 * 1000,
    ).toISOString();
    const fields = this.signed({
      version: 7,
      public_key: this.config.liqpayPublicKey,
      action: 'pay',
      amount: `${Math.floor(input.amount / 100)}.${String(input.amount % 100).padStart(2, '0')}`,
      currency: 'UAH',
      description: 'VIEUX FOU order',
      order_id: input.reference,
      server_url: `${this.config.publicApiUrl}/payments/webhooks/liqpay`,
      result_url: this.config.returnUrl,
      expired_date: expiresAt.slice(0, 19).replace('T', ' '),
      ...(this.config.testMode ? { sandbox: 1 } : {}),
    });
    return {
      checkout: { kind: 'form' as const, url: 'https://www.liqpay.ua/api/3/checkout', fields },
      expiresAt,
    };
  }

  async status(record: PaymentRecord): Promise<PaymentEvent | undefined> {
    return this.polls.run(record.orderId, () => this.readStatus(record));
  }

  private async readStatus(record: PaymentRecord): Promise<PaymentEvent | undefined> {
    return this.fetchStatus(record.reference);
  }

  private async fetchStatus(reference: string): Promise<PaymentEvent | undefined> {
    const fields = this.signed({
      version: 7,
      public_key: this.config.liqpayPublicKey,
      action: 'status',
      order_id: reference,
    });
    const result = await responseJson(
      await this.http('https://www.liqpay.ua/api/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(fields).toString(),
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      }),
    );
    if (result.result === 'error') {
      return undefined;
    }
    return { ...this.event(result), currentAttemptVerified: true };
  }

  async verifyWebhook(input: { data?: string; signature: string }): Promise<PaymentEvent> {
    if (
      !this.available ||
      !input.data ||
      input.data.length > 24000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(input.data)
    ) {
      throw new BusinessError('validation', 'Invalid payment callback');
    }
    const expected = Buffer.from(this.signature(input.data));
    const received = Buffer.from(input.signature);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
      throw new BusinessError('validation', 'Invalid payment signature');
    }
    let payload: unknown;
    try {
      payload = JSON.parse(Buffer.from(input.data, 'base64').toString('utf8'));
    } catch {
      throw new BusinessError('validation', 'Invalid payment callback');
    }
    const signed = this.event(object(payload));
    const replayKey = `${signed.reference}:${createHash('sha256').update(input.data).digest('hex')}`;
    const authoritative = await this.callbackLookups.run(replayKey, () =>
      this.fetchStatus(signed.reference),
    );
    if (!authoritative) {
      throw new BusinessError('unavailable', 'Payment confirmation temporarily unavailable');
    }
    if (
      authoritative.reference !== signed.reference ||
      authoritative.amount !== signed.amount ||
      authoritative.currency !== signed.currency
    ) {
      throw new BusinessError('validation', 'Payment callback merchant order mismatch');
    }
    if (
      authoritative.status === 'paid' &&
      (signed.status === 'reconciliation_required' || object(payload).status === 'sandbox')
    ) {
      return { ...authoritative, status: 'reconciliation_required' };
    }
    return authoritative;
  }

  private signed(payload: JsonObject) {
    const data = Buffer.from(JSON.stringify(payload)).toString('base64');
    return { data, signature: this.signature(data) };
  }

  private signature(data: string): string {
    return createHash('sha3-256')
      .update(this.config.liqpayPrivateKey + data + this.config.liqpayPrivateKey)
      .digest('base64');
  }

  private event(payload: JsonObject): PaymentEvent {
    if (
      payload.public_key !== this.config.liqpayPublicKey ||
      payload.currency !== 'UAH' ||
      payload.action !== 'pay'
    ) {
      throw new BusinessError('validation', 'Payment merchant, currency or action mismatch');
    }
    let status: PaymentEvent['status'] = 'pending';
    if (payload.status === 'success' || payload.status === 'wait_compensation') {
      status =
        payload.sandbox === 1 ||
        payload.sandbox === '1' ||
        this.config.testMode ||
        this.config.liqpayPublicKey.startsWith('sandbox_')
          ? 'reconciliation_required'
          : 'paid';
    } else if (['failure', 'error', 'try_again'].includes(String(payload.status))) {
      status = 'failed';
    } else if (['reversed', 'refund'].includes(String(payload.status))) {
      status = 'reversed';
    }
    return {
      provider: this.provider,
      reference: identifier(payload.order_id),
      providerId: identifier(payload.payment_id),
      amount: decimalMinor(payload.amount),
      currency: 'UAH',
      status,
      providerTime: timestamp(payload.end_date ?? payload.completion_date ?? payload.create_date),
    };
  }
}
