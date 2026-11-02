import type { RequestHandler } from 'express';
import { WriteBudget } from './write-budget';

export function writeLimiter(perClient: number): RequestHandler {
  const budget = new WriteBudget(perClient);
  return (request, response, next) => {
    if (request.method !== 'POST') {
      return next();
    }
    // Express deliberately does not trust caller-supplied X-Forwarded-For here.
    const retryAfter = budget.consume(request.ip ?? request.socket.remoteAddress ?? 'unknown');
    if (!retryAfter) {
      return next();
    }
    response.setHeader('Retry-After', String(retryAfter));
    response
      .status(429)
      .json({ statusCode: 429, message: 'Too many requests', error: 'Too Many Requests' });
  };
}
