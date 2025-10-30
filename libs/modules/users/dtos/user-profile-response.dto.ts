import { AuthMethod, UserRole, UserStatus } from '@shared/enums/user-enums';

export class UserProfileResponseDto {
  id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  role: UserRole;
  status: UserStatus;
  authMethod: AuthMethod;
  emailVerified: boolean;
  phoneVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
  fullName?: string;
}
