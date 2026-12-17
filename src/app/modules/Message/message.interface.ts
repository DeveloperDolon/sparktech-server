import { TAttachmentCategory } from '../Attachment/attachment.interface';

export type TMessageStatus = 'sent' | 'delivered' | 'read';
export type TMessageType = 'text' | 'image' | 'file' | 'call' | 'system';

export interface TMessageAttachmentRef {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  category: TAttachmentCategory;
  url: string;
}

export interface TMessageReaction {
  userId: string;
  emoji: string;
  createdAt?: Date;
}

export interface TMessage {
  id: string;
  sender: string;
  receiverId: string;
  chatRoom: string;
  content: string;
  messageType: TMessageType;
  attachments: TMessageAttachmentRef[];
  replyTo?: string | null;
  reactions: TMessageReaction[];
  status: TMessageStatus;
  deliveredAt?: Date | null;
  readBy?: string | null;
  readAt?: Date | null;
  isSeen: boolean;
  isEdited: boolean;
  editedAt?: Date | null;
  isDeleted: boolean;
  deletedAt?: Date | null;
  deletedFor: string[];
  isPinned: boolean;
  pinnedBy?: string | null;
  pinnedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}
