export class BusinessError extends Error {
  constructor(
    readonly code: 'validation' | 'not_found' | 'conflict' | 'unavailable',
    message: string,
  ) {
    super(message);
    this.name = 'BusinessError';
  }
}
