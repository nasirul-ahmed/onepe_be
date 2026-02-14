import { User } from "@modules/database/entities/user.entity";
import { UserProfileResponseDto } from "@modules/users/dtos/user-profile-response.dto";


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
