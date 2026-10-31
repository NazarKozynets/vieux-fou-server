import { Body, Controller, Inject, Post } from '@nestjs/common';
import { ApiBadRequestResponse, ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SubscribeNewsletterUseCase } from '../../application/subscribe-newsletter';
import { NewsletterRequestDto, NewsletterResponseDto } from './newsletter.dto';
import { HttpErrorResponseDto } from '../../../../presentation/http/http-error.dto';

@ApiTags('Newsletter')
@Controller('newsletter')
export class NewsletterController {
  constructor(@Inject(SubscribeNewsletterUseCase) private readonly subscribe: SubscribeNewsletterUseCase) {}
  @Post()
  @ApiOperation({ operationId: 'subscribeNewsletter' })
  @ApiCreatedResponse({ type: NewsletterResponseDto })
  @ApiBadRequestResponse({ type: HttpErrorResponseDto })
  create(@Body() body: NewsletterRequestDto) { return this.subscribe.execute(body.email, body.consent); }
}
