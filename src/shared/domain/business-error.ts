export class BusinessError extends Error {
  constructor(
    readonly code: 'validation' | 'not_found' | 'conflict',
    message: string,
  ) {
    super(message);
    this.name = 'BusinessError';
  }
}
