import httpStatus from 'http-status';
import config from '../../config';
import AppError from '../../errors/AppError';
import { emitToUser, isUserConnected } from '../../lib/socketRegistry';
import { ChatRoom } from '../ChatRoom/chatroom.model';
import { Message } from '../Message/message.model';
import { NotificationService } from '../Notification/notification.service';
import { User } from '../User/user.model';
import { TCallType } from './call.interface';
import { Call } from './call.model';

const activeCallTimers = new Map<string, NodeJS.Timeout>();

const clearCallTimer = (callId: string) => {
  const timer = activeCallTimers.get(callId);
  if (timer) {
    clearTimeout(timer);
    activeCallTimers.delete(callId);
  }
};

const USER_PUBLIC_FIELDS =
  'id name username email avatar status availability isOnline lastSeen';

const getIceServers = () => {
  const iceServers: Array<{
    urls: string | string[];
    username?: string;
    credential?: string;
  }> = config.stun_urls.map((url) => ({ urls: url }));

  if (config.turn_url) {
    iceServers.push({
      urls: config.turn_url.split(',').map((s) => s.trim()),
      username: config.turn_username || undefined,
      credential: config.turn_credential || undefined,
    });
  }

  return iceServers;
};

const ensureChatRoom = async (userA: string, userB: string) => {
  const participantKey = [userA, userB].sort().join(':');
  let room = await ChatRoom.findOne({
    $or: [
      { participantKey, isGroup: false },
      { users: { $all: [userA, userB], $size: 2 }, isGroup: false },
    ],
  });
  if (!room) {
    room = await ChatRoom.findOneAndUpdate(
      { participantKey, isGroup: false },
      {
        $setOnInsert: {
          users: [userA, userB],
          participantKey,
          isGroup: false,
          lastMessageAt: new Date(),
        },
      },
      { upsert: true, new: true },
    );
  }
  return room;
};

const createCallSummaryMessage = async (call: {
  id: string;
  chatRoomId: string;
  callerId: string;
  calleeId: string;
  callType: TCallType;
  status: string;
  durationSeconds: number;
}) => {
  const label = call.callType === 'video' ? 'Video call' : 'Audio call';
  let summary = label;
  if (call.status === 'completed') {
    const mins = Math.floor(call.durationSeconds / 60);
    const secs = call.durationSeconds % 60;
    const dur =
      mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
    summary = `${label} ended (${dur})`;
  } else if (call.status === 'missed') {
    summary = `Missed ${label.toLowerCase()}`;
  } else if (call.status === 'rejected') {
    summary = `${label} declined`;
  } else if (call.status === 'failed') {
    summary = `${label} failed`;
  }

  const calleeOnline = await isUserConnected(call.calleeId);
  const msg = await Message.create({
    chatRoom: call.chatRoomId,
    sender: call.callerId,
    receiverId: call.calleeId,
    content: summary,
    messageType: 'call',
    status: calleeOnline ? 'delivered' : 'sent',
    deliveredAt: calleeOnline ? new Date() : null,
    isSeen: false,
  });

  await ChatRoom.updateOne(
    { id: call.chatRoomId },
    { lastMessage: msg.id, lastMessageAt: new Date() },
  );

  const msgObj = msg.toObject();
  emitToUser(call.callerId, 'message', msgObj);
  emitToUser(call.calleeId, 'message', msgObj);
  emitToUser(call.callerId, 'chatroom:updated', {
    chatRoomId: call.chatRoomId,
    latestMessage: msgObj,
  });
  emitToUser(call.calleeId, 'chatroom:updated', {
    chatRoomId: call.chatRoomId,
    latestMessage: msgObj,
  });
};

const initiateCall = async (params: {
  callerId: string;
  calleeId: string;
  chatRoomId?: string;
  callType: TCallType;
}) => {
  const { callerId, calleeId, callType } = params;

  if (callerId === calleeId) {
    throw new AppError(httpStatus.BAD_REQUEST, 'Cannot call yourself');
  }

  const [caller, callee] = await Promise.all([
    User.findOne({ id: callerId }).select(USER_PUBLIC_FIELDS).lean(),
    User.findOne({ id: calleeId }).select(USER_PUBLIC_FIELDS).lean(),
  ]);

  if (!caller || !callee) {
    throw new AppError(httpStatus.NOT_FOUND, 'User not found');
  }

  // Prevent overlapping active calls
  const busyCall = await Call.findOne({
    status: { $in: ['ringing', 'connected'] },
    $or: [
      { callerId: calleeId },
      { calleeId: calleeId },
      { callerId },
      { calleeId: callerId },
    ],
  }).lean();

  if (busyCall) {
    throw new AppError(
      httpStatus.CONFLICT,
      busyCall.callerId === callerId || busyCall.calleeId === callerId
        ? 'You are already in an active call'
        : `${callee.name} is currently in another call`,
    );
  }

  const room = params.chatRoomId
    ? await ChatRoom.findOne({ id: params.chatRoomId })
    : await ensureChatRoom(callerId, calleeId);

  if (!room || !room.users.includes(callerId) || !room.users.includes(calleeId)) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      'Unauthorized to start a call in this conversation',
    );
  }

  const calleeOnline = await isUserConnected(calleeId);
  const call = await Call.create({
    chatRoomId: room.id,
    callerId,
    calleeId,
    callType,
    status: calleeOnline ? 'ringing' : 'missed',
    startedAt: new Date(),
    endedAt: calleeOnline ? null : new Date(),
    endReason: calleeOnline ? null : 'user_offline',
  });

  if (!calleeOnline) {
    await createCallSummaryMessage(call);
    await NotificationService.createAndEmitNotification({
      recipientId: calleeId,
      actorId: callerId,
      type: 'call_missed',
      title: `Missed ${callType} call`,
      body: `${caller.name} tried to ${callType === 'video' ? 'video ' : ''}call you while you were offline`,
      entityId: call.id,
      chatRoomId: room.id,
    });

    return {
      call: { ...call.toObject(), caller, callee },
      calleeOffline: true,
    };
  }

  // Auto-miss after 45 seconds if unanswered
  const timer = setTimeout(async () => {
    activeCallTimers.delete(call.id);
    const missed = await Call.findOneAndUpdate(
      { id: call.id, status: 'ringing' },
      { status: 'missed', endedAt: new Date(), endReason: 'no_answer' },
      { new: true },
    );
    if (missed) {
      await createCallSummaryMessage(missed);
      await NotificationService.createAndEmitNotification({
        recipientId: calleeId,
        actorId: callerId,
        type: 'call_missed',
        title: `Missed ${callType} call`,
        body: `You missed a ${callType} call from ${caller.name}`,
        entityId: missed.id,
        chatRoomId: room.id,
      });
      emitToUser(callerId, 'call:ended', {
        call: missed.toObject(),
        reason: 'no_answer',
      });
      emitToUser(calleeId, 'call:ended', {
        call: missed.toObject(),
        reason: 'no_answer',
      });
    }
  }, 45000);
  activeCallTimers.set(call.id, timer);

  const enrichedCall = { ...call.toObject(), caller, callee };

  emitToUser(calleeId, 'call:incoming', {
    call: enrichedCall,
    caller,
  });

  return {
    call: enrichedCall,
    calleeOffline: false,
  };
};

const acceptCall = async (callId: string, userId: string) => {
  const call = await Call.findOneAndUpdate(
    { id: callId, calleeId: userId, status: 'ringing' },
    { status: 'connected', connectedAt: new Date() },
    { new: true },
  );

  if (!call) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      'Call is no longer available to accept',
    );
  }

  clearCallTimer(callId);

  const payload = call.toObject();
  emitToUser(call.callerId, 'call:accepted', { call: payload });
  emitToUser(call.calleeId, 'call:accepted', { call: payload });

  return payload;
};

const rejectCall = async (
  callId: string,
  userId: string,
  reason = 'declined',
) => {
  const call = await Call.findOneAndUpdate(
    { id: callId, calleeId: userId, status: 'ringing' },
    { status: 'rejected', endedAt: new Date(), endReason: reason },
    { new: true },
  );

  if (!call) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      'Call is no longer ringing',
    );
  }

  clearCallTimer(callId);
  await createCallSummaryMessage(call);

  const callee = await User.findOne({ id: userId })
    .select('id name')
    .lean();
  await NotificationService.createAndEmitNotification({
    recipientId: call.callerId,
    actorId: userId,
    type: 'call_rejected',
    title: `${call.callType === 'video' ? 'Video' : 'Audio'} call declined`,
    body: `${callee?.name || 'User'} declined your call`,
    entityId: call.id,
    chatRoomId: call.chatRoomId,
  });

  const payload = call.toObject();
  emitToUser(call.callerId, 'call:rejected', { call: payload, reason });
  emitToUser(call.calleeId, 'call:rejected', { call: payload, reason });

  return payload;
};

const endCall = async (
  callId: string,
  userId: string,
  reason = 'hangup',
) => {
  const existing = await Call.findOne({ id: callId });
  if (!existing) {
    throw new AppError(httpStatus.NOT_FOUND, 'Call not found');
  }
  if (existing.callerId !== userId && existing.calleeId !== userId) {
    throw new AppError(httpStatus.FORBIDDEN, 'Unauthorized');
  }
  if (['completed', 'missed', 'rejected', 'failed'].includes(existing.status)) {
    return existing.toObject();
  }

  clearCallTimer(callId);
  const endedAt = new Date();
  let nextStatus: 'completed' | 'missed' | 'failed' = 'completed';
  let durationSeconds = 0;

  if (existing.status === 'ringing') {
    nextStatus = reason === 'failed' ? 'failed' : 'missed';
  } else if (existing.connectedAt) {
    durationSeconds = Math.max(
      0,
      Math.round((endedAt.getTime() - existing.connectedAt.getTime()) / 1000),
    );
    nextStatus = reason === 'failed' && durationSeconds === 0 ? 'failed' : 'completed';
  }

  const updated = await Call.findOneAndUpdate(
    { id: callId },
    {
      status: nextStatus,
      endedAt,
      durationSeconds,
      endReason: reason,
    },
    { new: true },
  );

  if (updated) {
    await createCallSummaryMessage(updated);
    if (nextStatus === 'missed') {
      const caller = await User.findOne({ id: updated.callerId })
        .select('name')
        .lean();
      await NotificationService.createAndEmitNotification({
        recipientId: updated.calleeId,
        actorId: updated.callerId,
        type: 'call_missed',
        title: `Missed ${updated.callType} call`,
        body: `Missed ${updated.callType} call from ${caller?.name || 'Contact'}`,
        entityId: updated.id,
        chatRoomId: updated.chatRoomId,
      });
    }

    const payload = updated.toObject();
    emitToUser(updated.callerId, 'call:ended', { call: payload, reason });
    emitToUser(updated.calleeId, 'call:ended', { call: payload, reason });
    return payload;
  }

  return existing.toObject();
};

const cleanupActiveCallsForDisconnectedUser = async (userId: string) => {
  const activeCalls = await Call.find({
    status: { $in: ['ringing', 'connected'] },
    $or: [{ callerId: userId }, { calleeId: userId }],
  });

  for (const call of activeCalls) {
    await endCall(call.id, userId, 'disconnected').catch(() => undefined);
  }
};

const verifyCallParticipant = async (callId: string, userId: string) => {
  const call = await Call.findOne({ id: callId }).lean();
  if (!call) return null;
  if (call.callerId !== userId && call.calleeId !== userId) return null;
  return call;
};

const getCallHistory = async (userId: string, page = 1, limit = 30) => {
  const skip = (page - 1) * limit;
  const filter = { $or: [{ callerId: userId }, { calleeId: userId }] };

  const [calls, total] = await Promise.all([
    Call.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Call.countDocuments(filter),
  ]);

  const userIds = Array.from(
    new Set(calls.flatMap((c) => [c.callerId, c.calleeId])),
  );
  const users = await User.find({ id: { $in: userIds } })
    .select(USER_PUBLIC_FIELDS)
    .lean();
  const userMap = new Map(users.map((u) => [u.id, u]));

  const enriched = calls.map((c) => ({
    ...c,
    caller: userMap.get(c.callerId) || null,
    callee: userMap.get(c.calleeId) || null,
    direction: c.callerId === userId ? 'outgoing' : 'incoming',
  }));

  return {
    calls: enriched,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

const getRoomCallHistory = async (chatRoomId: string, userId: string) => {
  const room = await ChatRoom.findOne({ id: chatRoomId }).lean();
  if (!room) {
    throw new AppError(httpStatus.NOT_FOUND, 'Conversation not found');
  }
  if (!room.users.includes(userId)) {
    throw new AppError(httpStatus.FORBIDDEN, 'Unauthorized');
  }

  return Call.find({ chatRoomId }).sort({ createdAt: -1 }).limit(50).lean();
};

export const CallService = {
  getIceServers,
  initiateCall,
  acceptCall,
  rejectCall,
  endCall,
  cleanupActiveCallsForDisconnectedUser,
  verifyCallParticipant,
  getCallHistory,
  getRoomCallHistory,
};
