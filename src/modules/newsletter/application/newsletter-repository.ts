export interface NewsletterRepository {
  subscribe(email: string, createdAt: string): Promise<void>;
}
