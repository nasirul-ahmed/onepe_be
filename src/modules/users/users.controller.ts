import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserOnly } from '@shared/decorators/auth.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';
import { RolesGuard } from '@shared/guards/roles.guard';
import { UserAuthGuard } from '@shared/guards/user-auth.guard';
import { sanitizeUser } from '@shared/helpers/sanitise-user';
import { UpdateProfileDto } from './dtos/update-profile.dto';
import { UserProfileResponseDto } from './dtos/user-profile-response.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@Controller('users')
@UserOnly()
@UseGuards(AuthGuard, RolesGuard, UserAuthGuard)
export class UsersController {
  constructor(private usersService: UsersService) {}

  @Get('profile')
  @ApiOperation({ summary: 'Get user profile' })
  async getProfile(@Request() req: any): Promise<UserProfileResponseDto> {
    const user = await this.usersService.findById(req.authUser.id);
    return sanitizeUser(user);
  }

  @Post('update-profile')
  @ApiOperation({ summary: 'Update user profile' })
  async updateProfile(@Request() req: any, @Body() updateData: UpdateProfileDto): Promise<UserProfileResponseDto> {
    const user = await this.usersService.updateProfile(req.authUser.id, updateData);
    return sanitizeUser(user);
  }
}
