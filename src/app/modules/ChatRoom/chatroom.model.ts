import { model, Schema } from 'mongoose';
import { TChatRoom } from './chatroom.interface';
import { v4 as uuidv4 } from 'uuid';

const chatRoomSchema = new Schema<TChatRoom>(
  {
    id: {
      type: String,
      unique: true,
      default: () => uuidv4(),
      index: true,
    },
    name: {
      type: String,
      required: false,
    },
    users: {
      type: [String],
      ref: 'User',
      required: true,
      index: true,
    },
    participantKey: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    messages: [
      {
        type: String,
        ref: 'Message',
      },
    ],
    isGroup: {
      type: Boolean,
      default: false,
    },
    lastMessage: {
      type: String,
      default: null,
    },
    lastMessageAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    pinnedMessages: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

export const ChatRoom = model<TChatRoom>('ChatRoom', chatRoomSchema);
