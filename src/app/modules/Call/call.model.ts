import { model, Schema } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { TCall } from './call.interface';

const callSchema = new Schema<TCall>(
  {
    id: {
      type: String,
      unique: true,
      default: () => uuidv4(),
      index: true,
    },
    chatRoomId: {
      type: String,
      required: true,
      index: true,
      ref: 'ChatRoom',
    },
    callerId: {
      type: String,
      required: true,
      index: true,
      ref: 'User',
    },
    calleeId: {
      type: String,
      required: true,
      index: true,
      ref: 'User',
    },
    callType: {
      type: String,
      enum: ['audio', 'video'],
      required: true,
    },
    status: {
      type: String,
      enum: ['ringing', 'connected', 'completed', 'missed', 'rejected', 'failed'],
      default: 'ringing',
      index: true,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    connectedAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    durationSeconds: {
      type: Number,
      default: 0,
    },
    endReason: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

callSchema.index({ callerId: 1, createdAt: -1 });
callSchema.index({ calleeId: 1, createdAt: -1 });

export const Call = model<TCall>('Call', callSchema);
