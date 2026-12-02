import { Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { BusinessError } from '../../shared/domain/business-error';

@Catch(BusinessError)
export class BusinessErrorFilter implements ExceptionFilter {
  catch(exception: BusinessError, host: ArgumentsHost) {
    const statusCode = { validation: 400, not_found: 404, conflict: 409, unavailable: 503 }[
      exception.code
    ];
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(statusCode)
      .json({ statusCode, message: exception.message, error: exception.code });
  }
}
