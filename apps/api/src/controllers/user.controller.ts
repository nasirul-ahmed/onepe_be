import { UsersService } from '@modules/users/users.service';
import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';

@Controller('user')
export class UserController {
  constructor(private readonly userService: UsersService) {}

  @UseGuards(AuthGuard)
  @Get('profile')
  getProfile(@Req() req: AuthenticatedRequest) {
    const user = req.authUser;

    console.log('UserController: getProfile called for user:', user);
    return {
      id: user.id,
      phone: user.phone,
      role: user.role,
      authMethod: user.authMethod,
    };
  }
}
