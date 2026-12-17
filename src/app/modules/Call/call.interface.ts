export type TCallType = 'audio' | 'video';

export type TCallStatus =
  | 'ringing'
  | 'connected'
  | 'completed'
  | 'missed'
  | 'rejected'
  | 'failed';

export interface TCall {
  id: string;
  chatRoomId: string;
  callerId: string;
  calleeId: string;
  callType: TCallType;
  status: TCallStatus;
  startedAt: Date;
  connectedAt?: Date | null;
  endedAt?: Date | null;
  durationSeconds: number;
  endReason?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}
