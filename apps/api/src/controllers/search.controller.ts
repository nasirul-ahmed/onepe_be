import { SearchService } from '@modules/search/search.service';
import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';

@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  search(@Query('q') q: string, @Req() req: AuthenticatedRequest) {
    return this.searchService.search(q, req.user);
  }

  @Post("add-item")
  addSearchItem(@Body() body: any) {
    return this.searchService.addSearchItem(body)
  }

}
