export type TFriendRequestStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'cancelled';

export interface TFriendRequest {
  id: string;
  senderId: string;
  receiverId: string;
  status: TFriendRequestStatus;
  respondedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface TFriendship {
  id: string;
  users: string[];
  userPairKey: string;
  createdAt?: Date;
  updatedAt?: Date;
}
