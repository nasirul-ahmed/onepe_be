import { Body, Controller, Get, Param, Post, Put, Request, UseGuards } from '@nestjs/common';
import { CMSAdmin, CMSOnly, SuperAdmin } from '@shared/decorators/auth.decorator';
import { CMSRole as CMSRoleEnum } from '@shared/enums/cms-enums';
import { CMSAuthGuard } from '@shared/guards/cms-auth.guard';
import { CMSAuthService, CMSLoginDto } from './services/cms-auth.service';
import { CMSUsersService } from './services/cms-users.service';

export interface UpdateCMSUserRoleDto {
  role: CMSRoleEnum;
}

@Controller('cms')
@UseGuards(CMSAuthGuard)
export class CMSController {
  constructor(
    private readonly cmsAuthService: CMSAuthService,
    private readonly cmsUsersService: CMSUsersService,
  ) {}

  @Post('login')
  async login(@Body() loginDto: CMSLoginDto) {
    // Login endpoint doesn't need CMS auth
    return this.cmsAuthService.login(loginDto);
  }

  @Get('dashboard')
  @CMSOnly()
  async getDashboard(@Request() req: any) {
    const cmsUser = req.cmsUser;

    // Get dashboard statistics
    const stats = await this.cmsUsersService.getStats();

    return {
      user: {
        id: cmsUser.id,
        email: cmsUser.email,
        role: cmsUser.role,
      },
      stats,
      message: 'CMS Dashboard',
    };
  }

  @Get('users')
  @CMSAdmin()
  async getAllCMSUsers() {
    const cmsUsers = await this.cmsUsersService.getAllCMSUsers();
    return {
      users: cmsUsers,
      total: cmsUsers.length,
    };
  }

  @Put('users/:id/role')
  @SuperAdmin()
  async updateCMSUserRole(@Param('id') userId: string, @Body() updateRoleDto: UpdateCMSUserRoleDto) {
    const { role } = updateRoleDto;
    const updatedUser = await this.cmsUsersService.updateRole(userId, role);

    return {
      message: 'CMS user role updated successfully',
      user: {
        id: updatedUser.id,
        email: updatedUser.email,
        firstName: updatedUser.firstName,
        lastName: updatedUser.lastName,
        role: updatedUser.role,
      },
    };
  }

  @Get('profile')
  @CMSOnly()
  async getProfile(@Request() req) {
    const cmsUser = req.cmsUser;
    const fullUser = await this.cmsUsersService.findById(cmsUser.id);

    return {
      id: fullUser.id,
      email: fullUser.email,
      firstName: fullUser.firstName,
      lastName: fullUser.lastName,
      role: fullUser.role,
      status: fullUser.status,
      lastLogin: fullUser.lastLogin,
      createdAt: fullUser.createdAt,
    };
  }
}
