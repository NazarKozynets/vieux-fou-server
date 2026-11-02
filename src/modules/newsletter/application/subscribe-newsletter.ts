import { BusinessError } from '../../../shared/domain/business-error';
import type { NewsletterRepository } from './newsletter-repository';

export class SubscribeNewsletterUseCase {
  constructor(private readonly repository: NewsletterRepository) {}
  async execute(email: string, consent: boolean) {
    if (!consent) {
      throw new BusinessError('validation', 'Подтвердите согласие на подписку');
    }
    await this.repository.subscribe(email.trim().toLowerCase(), new Date().toISOString());
    return { subscribed: true as const };
  }
}
