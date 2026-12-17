import { model, Schema } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { TFriendRequest, TFriendship } from './friend.interface';

const friendRequestSchema = new Schema<TFriendRequest>(
  {
    id: {
      type: String,
      unique: true,
      default: () => uuidv4(),
      index: true,
    },
    senderId: {
      type: String,
      required: true,
      index: true,
      ref: 'User',
    },
    receiverId: {
      type: String,
      required: true,
      index: true,
      ref: 'User',
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'cancelled'],
      default: 'pending',
      index: true,
    },
    respondedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

friendRequestSchema.index(
  { senderId: 1, receiverId: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'pending' },
  },
);

const friendshipSchema = new Schema<TFriendship>(
  {
    id: {
      type: String,
      unique: true,
      default: () => uuidv4(),
      index: true,
    },
    users: {
      type: [String],
      required: true,
      index: true,
      ref: 'User',
    },
    userPairKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
  },
  {
    timestamps: true,
  },
);

export const FriendRequest = model<TFriendRequest>(
  'FriendRequest',
  friendRequestSchema,
);
export const Friendship = model<TFriendship>('Friendship', friendshipSchema);
