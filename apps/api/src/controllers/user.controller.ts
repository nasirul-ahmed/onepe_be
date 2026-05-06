import { UsersService } from '@modules/users/users.service';
import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { NotAuthenticatedClientError } from '@shared/errors/client/not-authenticated.error';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';

@Controller('user')
@UseGuards(AuthGuard)
@IsAuthenticated(true)
export class UserController {
  constructor(private readonly userService: UsersService) {}

  @Get('profile')
  // @IsAuthenticated(true)
  async getProfile(@Req() req: AuthenticatedRequest) {
    const user = await this.userService.findById(req.user.id);

    if (!user || !user.id) {
      throw new NotAuthenticatedClientError({ context: this, message: 'User not authenticated' });
    }

    return { user };
  }
}
