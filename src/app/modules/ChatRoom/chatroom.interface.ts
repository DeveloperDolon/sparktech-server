export interface TChatRoom {
  id: string;
  name?: string;
  users: string[];
  participantKey?: string;
  messages: string[];
  isGroup: boolean;
  lastMessage?: string | null;
  lastMessageAt?: Date;
  pinnedMessages?: string[];
  createdAt?: Date;
  updatedAt?: Date;
}
