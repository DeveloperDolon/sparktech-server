export type TAttachmentCategory = 'image' | 'document' | 'audio' | 'video' | 'other';
export type TAttachmentPurpose = 'message' | 'avatar';

export interface TAttachment {
  id: string;
  uploaderId: string;
  chatRoomId?: string | null;
  purpose: TAttachmentPurpose;
  originalName: string;
  storedName: string;
  mimeType: string;
  size: number;
  storagePath: string;
  category: TAttachmentCategory;
  createdAt?: Date;
  updatedAt?: Date;
}
