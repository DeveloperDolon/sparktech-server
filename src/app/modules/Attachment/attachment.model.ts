import { model, Schema } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { TAttachment } from './attachment.interface';

const attachmentSchema = new Schema<TAttachment>(
  {
    id: {
      type: String,
      unique: true,
      default: () => uuidv4(),
      index: true,
    },
    uploaderId: {
      type: String,
      required: true,
      index: true,
      ref: 'User',
    },
    chatRoomId: {
      type: String,
      default: null,
      index: true,
      ref: 'ChatRoom',
    },
    purpose: {
      type: String,
      enum: ['message', 'avatar'],
      default: 'message',
    },
    originalName: {
      type: String,
      required: true,
    },
    storedName: {
      type: String,
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    size: {
      type: Number,
      required: true,
    },
    storagePath: {
      type: String,
      required: true,
    },
    category: {
      type: String,
      enum: ['image', 'document', 'audio', 'video', 'other'],
      default: 'other',
    },
  },
  {
    timestamps: true,
  },
);

export const Attachment = model<TAttachment>('Attachment', attachmentSchema);
