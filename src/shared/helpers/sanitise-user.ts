import { User } from '@modules/database/entities/user.entity';
import { UserProfileResponseDto } from '@modules/users/dtos/user-profile-response.dto';

// Allow-list: only these fields leave the API. Never spread the entity (password, tokenVersion, lastLoginIp).
export function sanitizeUser(user: User): UserProfileResponseDto {
  if (!user) return null;

  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    role: user.role,
    status: user.status,
    authMethod: user.authMethod,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    fullName: user.fullName,
  };
}
