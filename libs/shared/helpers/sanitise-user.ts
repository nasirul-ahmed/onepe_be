/* eslint-disable @typescript-eslint/no-unused-vars */
import { UserProfileResponseDto } from 'src/modules/users/dtos/user-profile-response.dto';
import { User } from 'src/modules/users/entities/user.entity';

export function sanitizeUser(user: User): UserProfileResponseDto {
  if (!user) return null;
  const {
    password,
    emailVerificationToken,
    phoneVerificationToken,
    passwordResetToken,
    passwordResetExpires,
    ...safeUser
  } = user;

  return safeUser;
}
