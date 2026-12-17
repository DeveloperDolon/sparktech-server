import crypto from 'crypto';
import httpStatus from 'http-status';
import AppError from '../../errors/AppError';
import config from '../../config';
import {
  TAvailabilityStatus,
  TLoginUser,
  TNotificationPreferences,
  TUser,
} from './user.interface';
import { User } from './user.model';
import { createToken, verifyToken } from './user.utils';
import { Friendship, FriendRequest } from '../Friend/friend.model';

const generateUniqueUsername = async (name: string, email: string) => {
  const baseSource = (name || email.split('@')[0] || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '')
    .slice(0, 18);
  const base = baseSource.length >= 3 ? baseSource : `user${baseSource}`;

  const existing = await User.exists({ username: base });
  if (!existing) return base;

  for (let i = 0; i < 10; i++) {
    const candidate = `${base}_${crypto.randomBytes(2).toString('hex')}`;
    const taken = await User.exists({ username: candidate });
    if (!taken) return candidate;
  }
  return `${base}_${Date.now().toString().slice(-5)}`;
};

const createUserIntoDB = async (payload: Partial<TUser>) => {
  const email = payload.email!.toLowerCase().trim();
  const existingEmail = await User.exists({ email });
  if (existingEmail) {
    throw new AppError(
      httpStatus.CONFLICT,
      'An account with this email already exists',
    );
  }

  let username = payload.username?.toLowerCase().trim();
  if (username) {
    const existingUsername = await User.exists({ username });
    if (existingUsername) {
      throw new AppError(httpStatus.CONFLICT, 'Username is already taken');
    }
  } else {
    username = await generateUniqueUsername(payload.name || '', email);
  }

  const user = await User.create({
    name: payload.name!.trim(),
    email,
    username,
    password: payload.password,
    lastActive: new Date(),
    lastSeen: new Date(),
    availability: 'online',
    status: 'offline',
    isOnline: false,
  });

  return user;
};

const issueAuthTokens = (user: TUser) => {
  const jwtPayload = {
    userId: user.id as string,
    email: user.email,
  };

  const accessToken = createToken(
    jwtPayload,
    config.jwt_secret as string,
    config.jwt_access_token_expires_time,
  );

  const refreshToken = createToken(
    jwtPayload,
    config.jwt_refresh_secret as string,
    config.jwt_refresh_token_expires_time,
  );

  return { accessToken, refreshToken };
};

const loginUser = async (payload: TLoginUser) => {
  const identifier = payload.email.toLowerCase().trim();
  const user = await User.findOne({
    $or: [{ email: identifier }, { username: identifier }],
  }).select('+password');

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, 'User not found!');
  }

  if (!(await User.isPasswordMatched(payload.password, user.password))) {
    throw new AppError(httpStatus.FORBIDDEN, 'Invalid email or password!');
  }

  await User.updateOne(
    { id: user.id },
    {
      lastActive: new Date(),
      lastSeen: new Date(),
    },
  );

  const safeUser = await User.findOne({ id: user.id });
  const { accessToken, refreshToken } = issueAuthTokens(user);

  return {
    accessToken,
    refreshToken,
    user: safeUser,
  };
};

const refreshUserToken = async (token: string) => {
  if (!token) {
    throw new AppError(httpStatus.UNAUTHORIZED, 'Refresh token is missing');
  }

  let decoded;
  try {
    decoded = verifyToken(token, config.jwt_refresh_secret as string);
  } catch {
    throw new AppError(httpStatus.UNAUTHORIZED, 'Invalid or expired refresh token');
  }

  const user = await User.findOne({ id: decoded.userId });
  if (!user) {
    throw new AppError(httpStatus.UNAUTHORIZED, 'User no longer exists');
  }

  const tokens = issueAuthTokens(user);
  return { ...tokens, user };
};

const fetchUserData = async (id: string) => {
  const user = await User.findOne({ id });
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, 'User not found');
  }
  return user;
};

const makeOfflineUser = async (id: string) => {
  const user = await User.findOneAndUpdate(
    { id },
    {
      status: 'offline',
      isOnline: false,
      lastActive: new Date(),
      lastSeen: new Date(),
    },
    { new: true },
  );

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, 'User not found');
  }

  return user;
};

const getOnlineUsers = async (userIds: string[]) => {
  const users = await User.find({
    id: { $in: userIds },
    $or: [{ isOnline: true }, { status: { $in: ['online', 'away', 'busy'] } }],
  });

  return users;
};

const updateUserProfile = async (
  userId: string,
  payload: {
    name?: string;
    username?: string;
    bio?: string;
    customStatus?: string;
    availability?: TAvailabilityStatus;
  },
) => {
  const updates: Record<string, unknown> = {};

  if (payload.name !== undefined) updates.name = payload.name.trim();
  if (payload.bio !== undefined) updates.bio = payload.bio.trim();
  if (payload.customStatus !== undefined)
    updates.customStatus = payload.customStatus.trim();
  if (payload.availability !== undefined) {
    updates.availability = payload.availability;
    updates.status = payload.availability;
  }

  if (payload.username !== undefined) {
    const normalized = payload.username.toLowerCase().trim();
    const conflict = await User.findOne({
      username: normalized,
      id: { $ne: userId },
    });
    if (conflict) {
      throw new AppError(httpStatus.CONFLICT, 'Username is already taken');
    }
    updates.username = normalized;
  }

  const updated = await User.findOneAndUpdate({ id: userId }, updates, {
    new: true,
    runValidators: true,
  });

  if (!updated) {
    throw new AppError(httpStatus.NOT_FOUND, 'User not found');
  }

  return updated;
};

const updateUserAvatar = async (userId: string, avatarUrl: string) => {
  const updated = await User.findOneAndUpdate(
    { id: userId },
    { avatar: avatarUrl },
    { new: true },
  );
  if (!updated) {
    throw new AppError(httpStatus.NOT_FOUND, 'User not found');
  }
  return updated;
};

const changePassword = async (
  userId: string,
  currentPassword: string,
  newPassword: string,
) => {
  const user = await User.findOne({ id: userId }).select('+password');
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, 'User not found');
  }

  const matched = await User.isPasswordMatched(currentPassword, user.password);
  if (!matched) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      'Current password is incorrect',
    );
  }

  user.password = newPassword;
  await user.save();
  return true;
};

const updateNotificationPreferences = async (
  userId: string,
  prefs: Partial<TNotificationPreferences>,
) => {
  const user = await User.findOne({ id: userId });
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, 'User not found');
  }

  const merged: TNotificationPreferences = {
    soundEnabled:
      prefs.soundEnabled ?? user.notificationPreferences?.soundEnabled ?? true,
    browserNotifications:
      prefs.browserNotifications ??
      user.notificationPreferences?.browserNotifications ??
      true,
    messagePreview:
      prefs.messagePreview ??
      user.notificationPreferences?.messagePreview ??
      true,
  };

  user.notificationPreferences = merged;
  await user.save();
  return user;
};

const requestPasswordResetOtp = async (email: string) => {
  const normalized = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalized });
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, 'No account found with this email');
  }

  const otp = crypto.randomInt(100000, 999999).toString();
  const otpHash = crypto.createHash('sha256').update(otp).digest('hex');

  user.resetOtpHash = otpHash;
  user.resetOtpExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
  await user.save();

  if (config.NODE_ENV !== 'production') {
    console.log(`[DEV PASSWORD RESET OTP] ${normalized}: ${otp}`);
  }

  return {
    email: normalized,
    expiresInSeconds: 900,
    ...(config.NODE_ENV !== 'production' ? { devOtp: otp } : {}),
  };
};

const verifyPasswordResetOtp = async (email: string, otp: string) => {
  const normalized = email.toLowerCase().trim();
  const otpHash = crypto.createHash('sha256').update(otp.trim()).digest('hex');

  const user = await User.findOne({ email: normalized }).select(
    '+resetOtpHash +resetOtpExpiresAt',
  );

  if (
    !user ||
    !user.resetOtpHash ||
    !user.resetOtpExpiresAt ||
    user.resetOtpHash !== otpHash ||
    user.resetOtpExpiresAt.getTime() < Date.now()
  ) {
    throw new AppError(httpStatus.BAD_REQUEST, 'Invalid or expired OTP code');
  }

  const resetToken = crypto.randomBytes(24).toString('hex');
  const resetTokenHash = crypto
    .createHash('sha256')
    .update(resetToken)
    .digest('hex');

  user.resetOtpHash = null;
  user.resetOtpExpiresAt = null;
  user.resetTokenHash = resetTokenHash;
  user.resetTokenExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
  await user.save();

  return { resetToken };
};

const resetPasswordWithToken = async (
  email: string,
  resetToken: string,
  newPassword: string,
) => {
  const normalized = email.toLowerCase().trim();
  const tokenHash = crypto
    .createHash('sha256')
    .update(resetToken.trim())
    .digest('hex');

  const user = await User.findOne({ email: normalized }).select(
    '+resetTokenHash +resetTokenExpiresAt +password',
  );

  if (
    !user ||
    !user.resetTokenHash ||
    !user.resetTokenExpiresAt ||
    user.resetTokenHash !== tokenHash ||
    user.resetTokenExpiresAt.getTime() < Date.now()
  ) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      'Invalid or expired password reset session',
    );
  }

  user.password = newPassword;
  user.resetTokenHash = null;
  user.resetTokenExpiresAt = null;
  await user.save();

  return true;
};

const searchUsers = async (authId: string, queryText: string, limit = 20) => {
  const trimmed = queryText.trim();
  const filter: Record<string, unknown> = { id: { $ne: authId } };

  if (trimmed) {
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [
      { name: regex },
      { username: regex },
      { email: regex },
    ];
  }

  const users = await User.find(filter)
    .select('id name username email avatar bio customStatus status availability isOnline lastActive lastSeen')
    .sort({ isOnline: -1, name: 1 })
    .limit(limit)
    .lean();

  const friendships = await Friendship.find({ users: authId }).lean();
  const friendSet = new Set<string>();
  for (const f of friendships) {
    const other = f.users.find((u) => u !== authId);
    if (other) friendSet.add(other);
  }

  const pendingRequests = await FriendRequest.find({
    status: 'pending',
    $or: [{ senderId: authId }, { receiverId: authId }],
  }).lean();

  const requestMap = new Map<
    string,
    { direction: 'sent' | 'received'; requestId: string }
  >();
  for (const req of pendingRequests) {
    if (req.senderId === authId) {
      requestMap.set(req.receiverId, {
        direction: 'sent',
        requestId: req.id,
      });
    } else {
      requestMap.set(req.senderId, {
        direction: 'received',
        requestId: req.id,
      });
    }
  }

  return users.map((u) => {
    const uid = u.id as string;
    const reqInfo = requestMap.get(uid);
    let friendshipStatus: 'friend' | 'pending_sent' | 'pending_received' | 'none' =
      'none';
    if (friendSet.has(uid)) {
      friendshipStatus = 'friend';
    } else if (reqInfo?.direction === 'sent') {
      friendshipStatus = 'pending_sent';
    } else if (reqInfo?.direction === 'received') {
      friendshipStatus = 'pending_received';
    }

    return {
      ...u,
      friendshipStatus,
      friendRequestId: reqInfo?.requestId || null,
    };
  });
};

export const UserService = {
  createUserIntoDB,
  loginUser,
  refreshUserToken,
  fetchUserData,
  makeOfflineUser,
  getOnlineUsers,
  updateUserProfile,
  updateUserAvatar,
  changePassword,
  updateNotificationPreferences,
  requestPasswordResetOtp,
  verifyPasswordResetOtp,
  resetPasswordWithToken,
  searchUsers,
};
