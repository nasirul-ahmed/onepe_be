import { UsersService } from '@modules/users/users.service';
import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@shared/guards/auth.guard';
import { Request } from 'express';

@Controller('user')
export class UserController {
  constructor(private readonly userService: UsersService) {}

  @UseGuards(AuthGuard)
  @Get('profile')
  getProfile(@Req() req: Request) {
    const user = req.user;

    console.log('UserController: getProfile called for user:', user);
    return {
      id: user.id,
      phone: user.phone,
      role: user.role,
      authMethod: user.authMethod,
    };
  }
}
