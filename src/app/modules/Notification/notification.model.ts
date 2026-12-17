import { model, Schema } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { TNotification } from './notification.interface';

const notificationSchema = new Schema<TNotification>(
  {
    id: {
      type: String,
      unique: true,
      default: () => uuidv4(),
      index: true,
    },
    recipientId: {
      type: String,
      required: true,
      index: true,
      ref: 'User',
    },
    actorId: {
      type: String,
      required: true,
      ref: 'User',
    },
    type: {
      type: String,
      enum: [
        'message',
        'friend_request',
        'friend_accepted',
        'call_incoming',
        'call_missed',
        'call_rejected',
      ],
      required: true,
    },
    title: {
      type: String,
      required: true,
    },
    body: {
      type: String,
      required: true,
    },
    entityId: {
      type: String,
      default: null,
    },
    chatRoomId: {
      type: String,
      default: null,
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, isRead: 1 });

export const Notification = model<TNotification>(
  'Notification',
  notificationSchema,
);
