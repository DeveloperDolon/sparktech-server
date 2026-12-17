import { model, Schema } from 'mongoose';
import bcrypt from 'bcrypt';
import config from '../../config';
import { v4 as uuidv4 } from 'uuid';
import { TUser, UserModel } from './user.interface';

const userSchema = new Schema<TUser, UserModel>(
  {
    id: {
      type: String,
      unique: true,
      default: () => uuidv4(),
      index: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    username: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
      select: 0,
    },
    avatar: {
      type: String,
      default: '',
    },
    bio: {
      type: String,
      default: '',
      maxlength: 250,
    },
    customStatus: {
      type: String,
      default: '',
      maxlength: 120,
    },
    availability: {
      type: String,
      enum: ['online', 'away', 'busy', 'offline'],
      default: 'online',
    },
    status: {
      type: String,
      enum: ['online', 'offline', 'away', 'busy'],
      default: 'offline',
    },
    isOnline: {
      type: Boolean,
      default: false,
    },
    lastActive: {
      type: Date,
      default: Date.now,
    },
    lastSeen: {
      type: Date,
      default: Date.now,
    },
    notificationPreferences: {
      soundEnabled: { type: Boolean, default: true },
      browserNotifications: { type: Boolean, default: true },
      messagePreview: { type: Boolean, default: true },
    },
    resetOtpHash: {
      type: String,
      select: 0,
      default: null,
    },
    resetOtpExpiresAt: {
      type: Date,
      select: 0,
      default: null,
    },
    resetTokenHash: {
      type: String,
      select: 0,
      default: null,
    },
    resetTokenExpiresAt: {
      type: Date,
      select: 0,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

userSchema.index({ name: 'text', username: 'text', email: 'text' });

userSchema.pre('save', async function (next) {
  if (!this.isModified('password') || !this.password) {
    return next();
  }

  this.password = await bcrypt.hash(
    this.password,
    Number(config.bcrypt_solid_rounds),
  );

  next();
});

userSchema.post('save', function (doc, next) {
  doc.password = '';
  next();
});

userSchema.statics.isUserExistByEmail = async function (email: string) {
  return await this.findOne({ email: email.toLowerCase().trim() }).select(
    '+password',
  );
};

userSchema.statics.isPasswordMatched = async function (
  plainTextPassword,
  hashedPassword,
) {
  return await bcrypt.compare(plainTextPassword, hashedPassword);
};

export const User = model<TUser, UserModel>('User', userSchema);
