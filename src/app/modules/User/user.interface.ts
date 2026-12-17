import { Model } from 'mongoose';

export type TAvailabilityStatus = 'online' | 'away' | 'busy' | 'offline';

export interface TNotificationPreferences {
  soundEnabled: boolean;
  browserNotifications: boolean;
  messagePreview: boolean;
}

export interface TUser {
  id?: string;
  name: string;
  username?: string;
  email: string;
  password: string;
  avatar?: string;
  bio?: string;
  customStatus?: string;
  availability?: TAvailabilityStatus;
  status?: TAvailabilityStatus;
  isOnline?: boolean;
  lastActive: Date;
  lastSeen?: Date;
  notificationPreferences?: TNotificationPreferences;
  resetOtpHash?: string | null;
  resetOtpExpiresAt?: Date | null;
  resetTokenHash?: string | null;
  resetTokenExpiresAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type TLoginUser = {
  email: string;
  password: string;
};

export interface UserModel extends Model<TUser> {
  isUserExistByEmail(email: string): Promise<TUser | null>;
  isPasswordMatched(
    plainTextPassword: string,
    hashedPassword: string,
  ): Promise<boolean>;
}
