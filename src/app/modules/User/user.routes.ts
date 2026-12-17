import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import validateRequest from '../../utiils/validateRequest';
import auth from '../../middleware/auth';
import { createMulterUploader } from '../Attachment/attachment.service';
import UserValidation from './user.validation';
import { UserController } from './user.controller';

const router: Router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again later.',
  },
});

const avatarUpload = createMulterUploader({
  purpose: 'avatar',
  maxSizeBytes: 5 * 1024 * 1024,
  imagesOnly: true,
});

router.post(
  '/register',
  authLimiter,
  validateRequest(UserValidation.userCreateValidation),
  UserController.register,
);

router.post(
  '/login',
  authLimiter,
  validateRequest(UserValidation.userLoginValidation),
  UserController.login,
);

router.post('/refresh-token', UserController.refreshToken);

router.post('/logout', auth(), UserController.logout);

router.post(
  '/forgot-password',
  authLimiter,
  validateRequest(UserValidation.forgotPasswordValidation),
  UserController.forgotPassword,
);

router.post(
  '/verify-otp',
  authLimiter,
  validateRequest(UserValidation.verifyOtpValidation),
  UserController.verifyOtp,
);

router.post(
  '/reset-password',
  authLimiter,
  validateRequest(UserValidation.resetPasswordValidation),
  UserController.resetPassword,
);

router.get('/me', auth(), UserController.me);

router.patch(
  '/profile',
  auth(),
  validateRequest(UserValidation.updateProfileValidation),
  UserController.updateProfile,
);

router.post(
  '/avatar',
  auth(),
  avatarUpload.single('avatar'),
  UserController.uploadAvatar,
);

router.patch(
  '/password',
  auth(),
  validateRequest(UserValidation.changePasswordValidation),
  UserController.changePassword,
);

router.patch(
  '/preferences',
  auth(),
  validateRequest(UserValidation.updatePreferencesValidation),
  UserController.updatePreferences,
);

router.post('/offline', auth(), UserController.offline);

router.get('/online-users', auth(), UserController.onlineUsers);

router.get('/search', auth(), UserController.searchUsers);

router.get('/:userId', auth(), UserController.getUserById);

export const UserRoutes = router;
