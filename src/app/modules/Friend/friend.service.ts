import httpStatus from 'http-status';
import AppError from '../../errors/AppError';
import { emitToUser } from '../../lib/socketRegistry';
import { NotificationService } from '../Notification/notification.service';
import { User } from '../User/user.model';
import { FriendRequest, Friendship } from './friend.model';

export const buildPairKey = (userA: string, userB: string) => {
  return [userA, userB].sort().join(':');
};

const USER_PUBLIC_FIELDS =
  'id name username email avatar bio customStatus status availability isOnline lastActive lastSeen';

const sendFriendRequest = async (senderId: string, receiverId: string) => {
  if (senderId === receiverId) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      'You cannot send a friend request to yourself',
    );
  }

  const [sender, receiver] = await Promise.all([
    User.findOne({ id: senderId }).select(USER_PUBLIC_FIELDS).lean(),
    User.findOne({ id: receiverId }).select(USER_PUBLIC_FIELDS).lean(),
  ]);

  if (!sender || !receiver) {
    throw new AppError(httpStatus.NOT_FOUND, 'User not found');
  }

  const pairKey = buildPairKey(senderId, receiverId);
  const alreadyFriends = await Friendship.exists({ userPairKey: pairKey });
  if (alreadyFriends) {
    throw new AppError(httpStatus.CONFLICT, 'You are already friends');
  }

  const existingOutgoing = await FriendRequest.findOne({
    senderId,
    receiverId,
    status: 'pending',
  });
  if (existingOutgoing) {
    throw new AppError(
      httpStatus.CONFLICT,
      'Friend request already sent',
    );
  }

  const existingIncoming = await FriendRequest.findOne({
    senderId: receiverId,
    receiverId: senderId,
    status: 'pending',
  });
  if (existingIncoming) {
    throw new AppError(
      httpStatus.CONFLICT,
      'This user has already sent you a friend request',
    );
  }

  const request = await FriendRequest.create({
    senderId,
    receiverId,
    status: 'pending',
  });

  const payload = {
    ...request.toObject(),
    sender,
    receiver,
  };

  await NotificationService.createAndEmitNotification({
    recipientId: receiverId,
    actorId: senderId,
    type: 'friend_request',
    title: 'New Friend Request',
    body: `${sender.name} sent you a friend request`,
    entityId: request.id,
  });

  emitToUser(receiverId, 'friend:update', {
    action: 'request_received',
    request: payload,
  });
  emitToUser(senderId, 'friend:update', {
    action: 'request_sent',
    request: payload,
  });

  return payload;
};

const acceptFriendRequest = async (requestId: string, authId: string) => {
  const updatedReq = await FriendRequest.findOneAndUpdate(
    { id: requestId, receiverId: authId, status: 'pending' },
    { status: 'accepted', respondedAt: new Date() },
    { new: true },
  );

  if (!updatedReq) {
    const existing = await FriendRequest.findOne({ id: requestId });
    if (!existing) {
      throw new AppError(httpStatus.NOT_FOUND, 'Friend request not found');
    }
    if (existing.receiverId !== authId) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        'You are not authorized to accept this friend request',
      );
    }
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Friend request is already ${existing.status}`,
    );
  }

  const pairKey = buildPairKey(updatedReq.senderId, updatedReq.receiverId);
  const users = [updatedReq.senderId, updatedReq.receiverId].sort();

  const friendship = await Friendship.findOneAndUpdate(
    { userPairKey: pairKey },
    { $setOnInsert: { users, userPairKey: pairKey } },
    { upsert: true, new: true },
  );

  const [sender, receiver] = await Promise.all([
    User.findOne({ id: updatedReq.senderId }).select(USER_PUBLIC_FIELDS).lean(),
    User.findOne({ id: updatedReq.receiverId }).select(USER_PUBLIC_FIELDS).lean(),
  ]);

  await NotificationService.createAndEmitNotification({
    recipientId: updatedReq.senderId,
    actorId: authId,
    type: 'friend_accepted',
    title: 'Friend Request Accepted',
    body: `${receiver?.name || 'Someone'} accepted your friend request`,
    entityId: updatedReq.id,
  });

  emitToUser(updatedReq.senderId, 'friend:update', {
    action: 'request_accepted',
    requestId: updatedReq.id,
    friend: receiver,
  });
  emitToUser(authId, 'friend:update', {
    action: 'request_accepted',
    requestId: updatedReq.id,
    friend: sender,
  });

  return {
    request: updatedReq,
    friendship,
    friend: sender,
  };
};

const rejectFriendRequest = async (requestId: string, authId: string) => {
  const updatedReq = await FriendRequest.findOneAndUpdate(
    { id: requestId, receiverId: authId, status: 'pending' },
    { status: 'rejected', respondedAt: new Date() },
    { new: true },
  );

  if (!updatedReq) {
    const existing = await FriendRequest.findOne({ id: requestId });
    if (!existing) {
      throw new AppError(httpStatus.NOT_FOUND, 'Friend request not found');
    }
    if (existing.receiverId !== authId) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        'You are not authorized to reject this friend request',
      );
    }
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Friend request is already ${existing.status}`,
    );
  }

  emitToUser(updatedReq.senderId, 'friend:update', {
    action: 'request_rejected',
    requestId: updatedReq.id,
  });
  emitToUser(authId, 'friend:update', {
    action: 'request_rejected',
    requestId: updatedReq.id,
  });

  return updatedReq;
};

const cancelFriendRequest = async (requestId: string, authId: string) => {
  const updatedReq = await FriendRequest.findOneAndUpdate(
    { id: requestId, senderId: authId, status: 'pending' },
    { status: 'cancelled', respondedAt: new Date() },
    { new: true },
  );

  if (!updatedReq) {
    const existing = await FriendRequest.findOne({ id: requestId });
    if (!existing) {
      throw new AppError(httpStatus.NOT_FOUND, 'Friend request not found');
    }
    if (existing.senderId !== authId) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        'You are not authorized to cancel this friend request',
      );
    }
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Friend request is already ${existing.status}`,
    );
  }

  emitToUser(updatedReq.receiverId, 'friend:update', {
    action: 'request_cancelled',
    requestId: updatedReq.id,
  });
  emitToUser(authId, 'friend:update', {
    action: 'request_cancelled',
    requestId: updatedReq.id,
  });

  return updatedReq;
};

const getFriendRequests = async (authId: string) => {
  const [incoming, outgoing] = await Promise.all([
    FriendRequest.find({ receiverId: authId, status: 'pending' })
      .sort({ createdAt: -1 })
      .lean(),
    FriendRequest.find({ senderId: authId, status: 'pending' })
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const userIds = Array.from(
    new Set([
      ...incoming.map((r) => r.senderId),
      ...outgoing.map((r) => r.receiverId),
    ]),
  );

  const users = await User.find({ id: { $in: userIds } })
    .select(USER_PUBLIC_FIELDS)
    .lean();
  const userMap = new Map(users.map((u) => [u.id, u]));

  return {
    incoming: incoming.map((r) => ({
      ...r,
      sender: userMap.get(r.senderId) || null,
    })),
    outgoing: outgoing.map((r) => ({
      ...r,
      receiver: userMap.get(r.receiverId) || null,
    })),
  };
};

const getFriendsList = async (authId: string) => {
  const friendships = await Friendship.find({ users: authId })
    .sort({ createdAt: -1 })
    .lean();

  const friendIds = friendships
    .map((f) => f.users.find((u) => u !== authId))
    .filter((id): id is string => Boolean(id));

  if (friendIds.length === 0) return [];

  const friends = await User.find({ id: { $in: friendIds } })
    .select(USER_PUBLIC_FIELDS)
    .sort({ isOnline: -1, name: 1 })
    .lean();

  return friends;
};

const removeFriend = async (authId: string, friendId: string) => {
  const pairKey = buildPairKey(authId, friendId);
  const deleted = await Friendship.findOneAndDelete({ userPairKey: pairKey });

  if (!deleted) {
    throw new AppError(httpStatus.NOT_FOUND, 'Friendship not found');
  }

  emitToUser(friendId, 'friend:update', {
    action: 'friend_removed',
    userId: authId,
  });
  emitToUser(authId, 'friend:update', {
    action: 'friend_removed',
    userId: friendId,
  });

  return { removed: true, friendId };
};

export const FriendService = {
  sendFriendRequest,
  acceptFriendRequest,
  rejectFriendRequest,
  cancelFriendRequest,
  getFriendRequests,
  getFriendsList,
  removeFriend,
};
