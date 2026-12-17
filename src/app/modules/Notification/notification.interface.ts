export type TNotificationType =
  | 'message'
  | 'friend_request'
  | 'friend_accepted'
  | 'call_incoming'
  | 'call_missed'
  | 'call_rejected';

export interface TNotification {
  id: string;
  recipientId: string;
  actorId: string;
  type: TNotificationType;
  title: string;
  body: string;
  entityId?: string | null;
  chatRoomId?: string | null;
  isRead: boolean;
  readAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}
