import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';
import { AdminAuthGuard } from '../../admin-auth.guard';
import { ADMIN_LOGIN_WINDOW_SECONDS, ADMIN_SESSION_TTL_MS } from '../../application/admin-auth';
import { AdminLoginDto, AdminSessionDto } from './admin-auth.dto';
import {
  ADMIN_SESSION_COOKIE,
  AdminHttpAccess,
  AdminRequestGuard,
  readAdminSession,
  sessionCookieOptions,
} from './admin-http-access';

@ApiTags('Admin authentication')
@ApiForbiddenResponse({ type: HttpErrorResponseDto })
@ApiServiceUnavailableResponse({ type: HttpErrorResponseDto })
@Controller('admin/auth')
export class AdminAuthController {
  constructor(@Inject(AdminHttpAccess) private readonly access: AdminHttpAccess) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AdminRequestGuard)
  @ApiOperation({ operationId: 'loginAdmin' })
  @ApiOkResponse({
    type: AdminSessionDto,
    headers: { 'Set-Cookie': { description: 'Admin session cookie', schema: { type: 'string' } } },
  })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  @ApiUnauthorizedResponse({ type: HttpErrorResponseDto })
  @ApiPayloadTooLargeResponse({ type: HttpErrorResponseDto })
  @ApiTooManyRequestsResponse({
    type: HttpErrorResponseDto,
    headers: { 'Retry-After': { description: 'Seconds to wait', schema: { type: 'integer' } } },
  })
  async login(
    @Body() body: AdminLoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AdminSessionDto> {
    const { auth, secure } = this.access.config;
    const result = await auth.login(body.password);
    switch (result.status) {
      case 'invalid':
        throw new UnauthorizedException('Invalid admin credentials');
      case 'limited':
        response.setHeader('Retry-After', String(ADMIN_LOGIN_WINDOW_SECONDS));
        throw new HttpException('Too many admin login attempts', HttpStatus.TOO_MANY_REQUESTS);
      case 'authenticated':
        response.cookie(ADMIN_SESSION_COOKIE, result.token, {
          ...sessionCookieOptions(secure),
          maxAge: ADMIN_SESSION_TTL_MS,
        });
        return { authenticated: true };
    }
  }

  @Get('session')
  @UseGuards(AdminAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ operationId: 'getAdminSession' })
  @ApiOkResponse({ type: AdminSessionDto })
  @ApiUnauthorizedResponse({ type: HttpErrorResponseDto })
  session(): AdminSessionDto {
    return { authenticated: true };
  }

  @Delete('session')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AdminRequestGuard)
  @ApiOperation({ operationId: 'logoutAdmin' })
  @ApiNoContentResponse({
    headers: {
      'Set-Cookie': { description: 'Clears the admin session', schema: { type: 'string' } },
    },
  })
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const { auth, secure } = this.access.config;
    await auth.logout(readAdminSession(request));
    response.clearCookie(ADMIN_SESSION_COOKIE, sessionCookieOptions(secure));
  }
}
