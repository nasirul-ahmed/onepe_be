import { SearchService } from '@modules/search/search.service';
import { Controller, Get, Query, Req } from '@nestjs/common';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';

/** App search. Index maintenance moved to the CMS (`/cms/search-items`, Phase B). */
@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  search(@Query('q') q: string, @Req() req: AuthenticatedRequest) {
    return this.searchService.search(q, req.user);
  }
}
