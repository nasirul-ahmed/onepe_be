import { UserPreferenceService } from '@modules/users/user-preference.service';
import { UsersService } from '@modules/users/users.service';
import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { NotAuthenticatedClientError } from '@shared/errors/client/not-authenticated.error';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { ZodValidationPipe } from '@shared/pipes/zod-validation.pipe';
import { AddContactSchema, UpdateContactSchema, UserPreferenceUpdateSchema } from '@shared/zod-schemas/user-preference';

@Controller('user')
@UseGuards(AuthGuard)
@IsAuthenticated(true)
export class UserController {
  constructor(
    private readonly userService: UsersService,
    private readonly userPreference: UserPreferenceService,
  ) {}

  @Get('profile')
  // @IsAuthenticated(true)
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
  async update(@Req() req, @Body(new ZodValidationPipe(UserPreferenceUpdateSchema)) body: any) {
    return this.userPreference.update(req.user.id, body);
  }

  @Get('preference')
  async getAll(@Req() req) {
    return this.userPreference.getOrCreate(req.user.id);
  }

  // Contacts — specific endpoints for REST clarity
  @Post('preference/contacts')
  async addContact(@Req() req, @Body(new ZodValidationPipe(AddContactSchema)) body: any) {
    return this.userPreference.addContact(req.user.id, body);
  }

  @Patch('preference/contacts/:phone')
  async updateContact(
    @Req() req,
    @Param('phone') phone: string,
    @Body(new ZodValidationPipe(UpdateContactSchema)) body: any,
  ) {
    return this.userPreference.updateContact(req.user.id, phone, body);
  }

  @Delete('preference/contacts/:phone')
  async removeContact(@Req() req, @Param('phone') phone: string) {
    return this.userPreference.removeContact(req.user.id, phone);
  }

  @Get('preference/contacts/due')
  async getDueContacts(@Req() req) {
    return this.userPreference.getDueContacts(req.user.id);
  }
}
