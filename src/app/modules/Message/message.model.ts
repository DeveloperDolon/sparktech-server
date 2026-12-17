import { model, Schema } from 'mongoose';
import { TMessage } from './message.interface';
import { v4 as uuidv4 } from 'uuid';

const attachmentRefSchema = new Schema(
  {
    id: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    category: {
      type: String,
      enum: ['image', 'document', 'audio', 'video', 'other'],
      default: 'other',
    },
    url: { type: String, required: true },
  },
  { _id: false },
);

const reactionSchema = new Schema(
  {
    userId: { type: String, required: true },
    emoji: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const messageSchema = new Schema<TMessage>(
  {
    id: {
      type: String,
      unique: true,
      default: () => uuidv4(),
      index: true,
    },
    sender: {
      type: String,
      required: true,
      ref: 'User',
      index: true,
    },
    receiverId: {
      type: String,
      ref: 'User',
      index: true,
    },
    content: {
      type: String,
      default: '',
    },
    messageType: {
      type: String,
      enum: ['text', 'image', 'file', 'call', 'system'],
      default: 'text',
    },
    attachments: {
      type: [attachmentRefSchema],
      default: [],
    },
    replyTo: {
      type: String,
      default: null,
      ref: 'Message',
    },
    reactions: {
      type: [reactionSchema],
      default: [],
    },
    chatRoom: {
      type: String,
      ref: 'ChatRoom',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['sent', 'delivered', 'read'],
      default: 'sent',
      index: true,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    readBy: {
      type: String,
      default: null,
      ref: 'User',
    },
    readAt: {
      type: Date,
      default: null,
    },
    isSeen: {
      type: Boolean,
      default: false,
      index: true,
    },
    isEdited: {
      type: Boolean,
      default: false,
    },
    editedAt: {
      type: Date,
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedFor: {
      type: [String],
      default: [],
    },
    isPinned: {
      type: Boolean,
      default: false,
      index: true,
    },
    pinnedBy: {
      type: String,
      default: null,
    },
    pinnedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

messageSchema.index({ chatRoom: 1, createdAt: -1 });
messageSchema.index({ receiverId: 1, status: 1 });
messageSchema.index({ content: 'text' });

export const Message = model<TMessage>('Message', messageSchema);
