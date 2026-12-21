import { UserPreferenceService } from '@modules/users/user-preference.service';
import { UsersService } from '@modules/users/users.service';
import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { NotAuthenticatedClientError } from '@shared/errors/client/not-authenticated.error';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import { AddContactDto, UpdateContactDto, UpdateUserPreferenceDto } from '../dtos/user-preference.dto';

@Controller('user')
@UseGuards(AuthGuard)
@IsAuthenticated(true)
export class UserController {
  constructor(
    private readonly userService: UsersService,
    private readonly userPreference: UserPreferenceService,
  ) {}

  @Get('profile')
  async getProfile(@Req() req: AuthenticatedRequest) {
    const user = await this.userService.findById(req.user.id);

    if (!user || !user.id) {
      throw new NotAuthenticatedClientError({ context: this, message: 'User not authenticated' });
    }

    return { user };
  }

  // =============================
  // User preference endpoints
  // =============================
  @Patch('preference')
  async update(
    @Req() req: AuthenticatedRequest,
    @Body(createValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) body: UpdateUserPreferenceDto,
  ) {
    return this.userPreference.update(req.user.id, body);
  }

  @Get('preference')
  async getAll(@Req() req: AuthenticatedRequest) {
    return this.userPreference.getOrCreate(req.user.id);
  }

  // Contacts — specific endpoints for REST clarity
  @Post('preference/contacts')
  async addContact(
    @Req() req: AuthenticatedRequest,
    @Body(createValidationPipe({ whitelist: true })) body: AddContactDto,
  ) {
    return this.userPreference.addContact(req.user.id, body);
  }

  @Patch('preference/contacts/:phone')
  async updateContact(
    @Req() req: AuthenticatedRequest,
    @Param('phone') phone: string,
    @Body(createValidationPipe({ whitelist: true })) body: UpdateContactDto,
  ) {
    return this.userPreference.updateContact(req.user.id, phone, body);
  }

  @Delete('preference/contacts/:phone')
  async removeContact(@Req() req: AuthenticatedRequest, @Param('phone') phone: string) {
    return this.userPreference.removeContact(req.user.id, phone);
  }

  @Get('preference/contacts/due')
  async getDueContacts(@Req() req: AuthenticatedRequest) {
    return this.userPreference.getDueContacts(req.user.id);
  }
}
