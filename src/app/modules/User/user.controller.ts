import httpStatus from 'http-status';
import catchAsync from '../../utiils/catchAsync';
import sendResponse from '../../utiils/sendResponse';
import config from '../../config';
import { UserService } from './user.service';
import {
  emitToUser,
  getOnlineUserIds,
  getSocketIO,
} from '../../lib/socketRegistry';
import { AttachmentService } from '../Attachment/attachment.service';

const cookieOptions = {
  httpOnly: true,
  secure: config.NODE_ENV === 'production',
  sameSite: (config.NODE_ENV === 'production' ? 'none' : 'lax') as
    | 'none'
    | 'lax',
};

const setAuthCookies = (
  res: import('express').Response,
  accessToken: string,
  refreshToken: string,
) => {
  res.cookie('accessToken', accessToken, {
    ...cookieOptions,
    maxAge: config.jwt_access_token_expires_time * 1000,
  });

  res.cookie('refreshToken', refreshToken, {
    ...cookieOptions,
    maxAge: config.jwt_refresh_token_expires_time * 1000,
  });
};

const register = catchAsync(async (req, res) => {
  const userPayload = req.body?.user
    ? {
        name: req.body.user.name,
        email: req.body.user.email,
        username: req.body.user.username,
        password: req.body.password,
      }
    : {
        name: req.body.name,
        email: req.body.email,
        username: req.body.username,
        password: req.body.password,
      };

  const result = await UserService.createUserIntoDB(userPayload);

  return sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: 'User created successfully',
    data: result,
  });
});

const login = catchAsync(async (req, res) => {
  const result = await UserService.loginUser(req.body);
  setAuthCookies(res, result.accessToken, result.refreshToken);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'User login successful!',
    data: result,
  });
});

const refreshToken = catchAsync(async (req, res) => {
  const token = req.cookies?.refreshToken || req.body?.refreshToken;
  const result = await UserService.refreshUserToken(token);
  setAuthCookies(res, result.accessToken, result.refreshToken);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Token refreshed successfully',
    data: result,
  });
});

const logout = catchAsync(async (req, res) => {
  const userId = (req.user as { userId?: string })?.userId;
  if (userId) {
    await UserService.makeOfflineUser(userId);
    const io = getSocketIO();
    if (io) {
      io.emit('presence:update', {
        userId,
        isOnline: false,
        status: 'offline',
        lastSeen: new Date(),
      });
    }
  }

  res.clearCookie('accessToken', cookieOptions);
  res.clearCookie('refreshToken', cookieOptions);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Logged out successfully',
    data: null,
  });
});

const me = catchAsync(async (req, res) => {
  const userId = (req?.user as { userId: string })?.userId;
  const result = await UserService.fetchUserData(userId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Me data fetched successfully!',
    data: result,
  });
});

const updateProfile = catchAsync(async (req, res) => {
  const userId = (req?.user as { userId: string })?.userId;
  const result = await UserService.updateUserProfile(userId, req.body);

  const io = getSocketIO();
  if (io) {
    io.emit('presence:update', {
      userId,
      name: result.name,
      username: result.username,
      avatar: result.avatar,
      bio: result.bio,
      customStatus: result.customStatus,
      availability: result.availability,
      status: result.isOnline ? result.availability || 'online' : 'offline',
      isOnline: result.isOnline,
      lastSeen: result.lastSeen,
    });
  }

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Profile updated successfully',
    data: result,
  });
});

const uploadAvatar = catchAsync(async (req, res) => {
  const userId = (req?.user as { userId: string })?.userId;
  const file = req.file;
  const saved = await AttachmentService.saveUploadedAttachments({
    files: file ? [file] : [],
    uploaderId: userId,
    purpose: 'avatar',
  });

  const avatarUrl = `/files/avatars/${saved[0].storedName}`;
  const updatedUser = await UserService.updateUserAvatar(userId, avatarUrl);

  const io = getSocketIO();
  if (io) {
    io.emit('presence:update', {
      userId,
      avatar: avatarUrl,
    });
  }

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Avatar updated successfully',
    data: updatedUser,
  });
});

const changePassword = catchAsync(async (req, res) => {
  const userId = (req?.user as { userId: string })?.userId;
  const { currentPassword, newPassword } = req.body;
  await UserService.changePassword(userId, currentPassword, newPassword);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Password changed successfully',
    data: null,
  });
});

const updatePreferences = catchAsync(async (req, res) => {
  const userId = (req?.user as { userId: string })?.userId;
  const result = await UserService.updateNotificationPreferences(
    userId,
    req.body,
  );
  emitToUser(userId, 'user:preferences-updated', result.notificationPreferences);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Notification preferences updated',
    data: result,
  });
});

const forgotPassword = catchAsync(async (req, res) => {
  const result = await UserService.requestPasswordResetOtp(req.body.email);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Verification OTP generated. Check your email.',
    data: result,
  });
});

const verifyOtp = catchAsync(async (req, res) => {
  const result = await UserService.verifyPasswordResetOtp(
    req.body.email,
    req.body.otp,
  );

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'OTP verified successfully',
    data: result,
  });
});

const resetPassword = catchAsync(async (req, res) => {
  await UserService.resetPasswordWithToken(
    req.body.email,
    req.body.resetToken,
    req.body.newPassword,
  );

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Password reset successfully. You can now log in.',
    data: null,
  });
});

const offline = catchAsync(async (req, res) => {
  const userId = (req?.user as { userId: string })?.userId;
  const result = await UserService.makeOfflineUser(userId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'User is offline now!',
    data: result,
  });
});

const onlineUsers = catchAsync(async (req, res) => {
  const authId = (req?.user as { userId: string })?.userId;
  const allOnline = await getOnlineUserIds();
  const userIds = allOnline.filter((id) => id !== authId);
  const result = await UserService.getOnlineUsers(userIds);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Online users fetched successfully!',
    data: result,
  });
});

const searchUsers = catchAsync(async (req, res) => {
  const authId = (req?.user as { userId: string })?.userId;
  const q = String(req.query.q || '');
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const result = await UserService.searchUsers(authId, q, limit);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Users fetched successfully',
    data: result,
  });
});

const getUserById = catchAsync(async (req, res) => {
  const result = await UserService.fetchUserData(req.params.userId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'User fetched successfully',
    data: result,
  });
});

export const UserController = {
  register,
  login,
  refreshToken,
  logout,
  me,
  updateProfile,
  uploadAvatar,
  changePassword,
  updatePreferences,
  forgotPassword,
  verifyOtp,
  resetPassword,
  offline,
  onlineUsers,
  searchUsers,
  getUserById,
};
