import { SearchService } from '@modules/search/search.service';
import { Body, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsInternalOnly } from '@shared/decorators/internal-only.decorator';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import { AddSearchItemDto } from '../dtos/search.dto';

@Controller('search')
@UseGuards(AuthGuard)
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  search(@Query('q') q: string, @Req() req: AuthenticatedRequest) {
    return this.searchService.search(q, req.user);
  }

  // Admin-only: seeds the search index, so it must not be reachable by app users.
  @Post('add-item')
  @IsAuthenticated(true)
  @IsInternalOnly(true)
  addSearchItem(@Body(createValidationPipe({ whitelist: true })) body: AddSearchItemDto) {
    return this.searchService.addSearchItem(body);
  }
}
