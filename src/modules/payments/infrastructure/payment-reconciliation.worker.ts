import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { Payments } from '../application/payments';
import { PostgresPaymentsRepository } from './postgres-payments.repository';

@Injectable()
export class PaymentReconciliationWorker
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(PaymentReconciliationWorker.name);
  private timer?: NodeJS.Timeout;
  private active?: Promise<void>;

  constructor(
    @Inject(Payments) private readonly payments: Payments,
    @Inject(PostgresPaymentsRepository) private readonly repository: PostgresPaymentsRepository,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      void this.tick().catch(() => this.logger.warn('Payment reconciliation batch failed'));
    }, 15000);
    this.timer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.active?.catch(() => undefined);
  }

  tick(): Promise<void> {
    this.active ??= this.runBatch().finally(() => {
      this.active = undefined;
    });
    return this.active;
  }

  private async runBatch(): Promise<void> {
    const due = await this.repository.claimDue();
    const outcomes = await Promise.allSettled(
      due.map(async (record) => {
        try {
          await this.payments.refresh(record);
        } finally {
          await this.repository.reviewOutstanding(record.orderId);
        }
      }),
    );
    if (outcomes.some((outcome) => outcome.status === 'rejected')) {
      this.logger.warn('Some payments could not be reconciled');
    }
  }
}
