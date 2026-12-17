import { z } from 'zod';

const userCreateValidation = z.object({
  body: z.union([
    z.object({
      password: z.string().min(6, 'Password must be at least 6 characters!'),
      user: z.object({
        name: z.string().min(2, 'Name must be at least 2 characters!').max(60),
        email: z.string().email('Valid email is required'),
        username: z
          .string()
          .min(3)
          .max(30)
          .regex(
            /^[a-zA-Z0-9_.-]+$/,
            'Username may only contain letters, numbers, underscores, dots, and hyphens',
          )
          .optional(),
      }),
    }),
    z.object({
      name: z.string().min(2, 'Name must be at least 2 characters!').max(60),
      email: z.string().email('Valid email is required'),
      password: z.string().min(6, 'Password must be at least 6 characters!'),
      username: z
        .string()
        .min(3)
        .max(30)
        .regex(
          /^[a-zA-Z0-9_.-]+$/,
          'Username may only contain letters, numbers, underscores, dots, and hyphens',
        )
        .optional(),
    }),
  ]),
});

const userLoginValidation = z.object({
  body: z.object({
    email: z.string().min(1, 'Email or username is required'),
    password: z.string().min(1, 'Password is required').max(100),
  }),
});

const updateProfileValidation = z.object({
  body: z.object({
    name: z.string().min(2).max(60).optional(),
    username: z
      .string()
      .min(3)
      .max(30)
      .regex(
        /^[a-zA-Z0-9_.-]+$/,
        'Username may only contain letters, numbers, underscores, dots, and hyphens',
      )
      .optional(),
    bio: z.string().max(250).optional(),
    customStatus: z.string().max(120).optional(),
    availability: z.enum(['online', 'away', 'busy', 'offline']).optional(),
  }),
});

const changePasswordValidation = z.object({
  body: z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z.string().min(6, 'New password must be at least 6 characters'),
  }),
});

const updatePreferencesValidation = z.object({
  body: z.object({
    soundEnabled: z.boolean().optional(),
    browserNotifications: z.boolean().optional(),
    messagePreview: z.boolean().optional(),
  }),
});

const forgotPasswordValidation = z.object({
  body: z.object({
    email: z.string().email('Valid email is required'),
  }),
});

const verifyOtpValidation = z.object({
  body: z.object({
    email: z.string().email('Valid email is required'),
    otp: z.string().min(4).max(10),
  }),
});

const resetPasswordValidation = z.object({
  body: z.object({
    email: z.string().email('Valid email is required'),
    resetToken: z.string().min(10),
    newPassword: z.string().min(6, 'Password must be at least 6 characters'),
  }),
});

const UserValidation = {
  userCreateValidation,
  userLoginValidation,
  updateProfileValidation,
  changePasswordValidation,
  updatePreferencesValidation,
  forgotPasswordValidation,
  verifyOtpValidation,
  resetPasswordValidation,
};

export default UserValidation;
