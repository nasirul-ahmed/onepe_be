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
  getProfile(@Req() req: AuthenticatedRequest) {
    const user = req.user;

    if (!user || !user.id) {
      throw new NotAuthenticatedClientError({ context: this, message: 'User not authenticated' });
    }

    return {
      user: {
        id: user.id,
        phone: user.phone,
        role: user.role,
        authMethod: user.authMethod,
      },
    };
  }
}
