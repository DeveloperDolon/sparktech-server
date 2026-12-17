import { Request } from 'express';
import httpStatus from 'http-status';
import { isValidObjectId } from 'mongoose';
import AppError from '../../errors/AppError';
import { User } from '../User/user.model';
import { Message } from '../Message/message.model';
import { ChatRoom } from './chatroom.model';

const buildParticipantKey = (userA: string, userB: string) =>
  [userA, userB].sort().join(':');

const USER_PUBLIC_PROJECTION = {
  id: 1,
  name: 1,
  username: 1,
  email: 1,
  avatar: 1,
  bio: 1,
  customStatus: 1,
  status: 1,
  availability: 1,
  isOnline: 1,
  lastActive: 1,
  lastSeen: 1,
};

const createChatRoomIntoDB = async (req: Request) => {
  const { userId } = req.body;
  const authId = (req?.user as { userId: string })?.userId;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));
  const skip = (page - 1) * limit;

  if (!userId) {
    throw new AppError(httpStatus.BAD_REQUEST, 'Target userId is required');
  }
  if (userId === authId) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      'Cannot create a private conversation with yourself',
    );
  }

  const targetUser = await User.findOne({ id: userId });
  if (!targetUser) {
    throw new AppError(httpStatus.NOT_FOUND, 'Target user not found');
  }

  const participantKey = buildParticipantKey(authId, userId);

  let chatRoom = await ChatRoom.findOne({
    $or: [
      { participantKey, isGroup: false },
      { users: { $all: [userId, authId], $size: 2 }, isGroup: false },
    ],
  });

  if (!chatRoom) {
    chatRoom = await ChatRoom.findOneAndUpdate(
      { participantKey, isGroup: false },
      {
        $setOnInsert: {
          users: [authId, userId],
          participantKey,
          isGroup: false,
          lastMessageAt: new Date(),
        },
      },
      { upsert: true, new: true },
    );
  } else if (!chatRoom.participantKey) {
    chatRoom.participantKey = participantKey;
    await chatRoom.save().catch(() => undefined);
  }

  if (!chatRoom) {
    throw new AppError(
      httpStatus.INTERNAL_SERVER_ERROR,
      'Failed to create conversation',
    );
  }

  const [otherUsers, messagesDesc, totalMessages, pinnedMessages] =
    await Promise.all([
      User.find({ id: { $in: chatRoom.users, $ne: authId } })
        .select(USER_PUBLIC_PROJECTION)
        .lean(),
      Message.find({
        chatRoom: chatRoom.id,
        deletedFor: { $ne: authId },
      })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Message.countDocuments({
        chatRoom: chatRoom.id,
        deletedFor: { $ne: authId },
      }),
      Message.find({
        chatRoom: chatRoom.id,
        isPinned: true,
        isDeleted: { $ne: true },
        deletedFor: { $ne: authId },
      })
        .sort({ pinnedAt: -1 })
        .lean(),
    ]);

  // Populate replyTo snapshots for loaded messages
  const replyIds = messagesDesc
    .map((m) => m.replyTo)
    .filter((id): id is string => Boolean(id));
  const replyDocs = replyIds.length
    ? await Message.find({ id: { $in: replyIds } })
        .select('id sender content messageType attachments isDeleted createdAt')
        .lean()
    : [];
  const replyMap = new Map(replyDocs.map((r) => [r.id, r]));

  const messages = messagesDesc.reverse().map((m) => ({
    ...m,
    replyToMessage: m.replyTo ? replyMap.get(m.replyTo) || null : null,
  }));

  return {
    ...chatRoom.toObject(),
    users: otherUsers,
    messages,
    pinnedMessagesList: pinnedMessages,
    hasMore: skip + messages.length < totalMessages,
    totalMessages,
  };
};

const getChatRoomList = async (authId: string, searchQuery = '') => {
  const rooms = await ChatRoom.aggregate([
    {
      $match: {
        users: { $in: [authId.trim()] },
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: 'users',
        foreignField: 'id',
        pipeline: [{ $project: USER_PUBLIC_PROJECTION }],
        as: 'usersData',
      },
    },
    {
      $lookup: {
        from: 'messages',
        let: { chatRoom: '$id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$chatRoom', '$$chatRoom'] },
                  { $not: { $in: [authId, { $ifNull: ['$deletedFor', []] }] } },
                ],
              },
            },
          },
          { $sort: { createdAt: -1 } },
          { $limit: 1 },
        ],
        as: 'latestMessage',
      },
    },
    {
      $lookup: {
        from: 'messages',
        let: { chatRoom: '$id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$chatRoom', '$$chatRoom'] },
                  { $eq: ['$receiverId', authId] },
                  { $eq: ['$isSeen', false] },
                  { $ne: ['$isDeleted', true] },
                  { $not: { $in: [authId, { $ifNull: ['$deletedFor', []] }] } },
                ],
              },
            },
          },
          { $count: 'count' },
        ],
        as: 'unreadAgg',
      },
    },
    {
      $addFields: {
        unreadCount: {
          $ifNull: [{ $arrayElemAt: ['$unreadAgg.count', 0] }, 0],
        },
        sortTime: {
          $ifNull: [
            { $arrayElemAt: ['$latestMessage.createdAt', 0] },
            '$lastMessageAt',
            '$updatedAt',
          ],
        },
      },
    },
    { $project: { unreadAgg: 0 } },
    { $sort: { sortTime: -1 } },
  ]);

  const trimmed = searchQuery.trim().toLowerCase();
  if (!trimmed) return rooms;

  return rooms.filter((room) => {
    const otherUser = (room.usersData || []).find(
      (u: { id: string }) => u.id !== authId,
    );
    const nameMatch = otherUser?.name?.toLowerCase().includes(trimmed);
    const usernameMatch = otherUser?.username?.toLowerCase().includes(trimmed);
    const msgMatch = room.latestMessage?.[0]?.content
      ?.toLowerCase()
      .includes(trimmed);
    return Boolean(nameMatch || usernameMatch || msgMatch);
  });
};

const getSingleChatRoom = async (chatRoomId: string, authId: string) => {
  const query = isValidObjectId(chatRoomId)
    ? { $or: [{ id: chatRoomId }, { _id: chatRoomId }] }
    : { id: chatRoomId };

  const chatRoom = await ChatRoom.findOne(query).lean();
  if (!chatRoom) {
    throw new AppError(httpStatus.NOT_FOUND, 'Conversation not found');
  }

  if (!chatRoom.users.includes(authId)) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      'You are not authorized to access this conversation',
    );
  }

  const users = await User.find({ id: { $in: chatRoom.users } })
    .select(USER_PUBLIC_PROJECTION)
    .lean();

  return {
    ...chatRoom,
    users,
  };
};

const getChatRoomMedia = async (chatRoomId: string, authId: string) => {
  const chatRoom = await ChatRoom.findOne({ id: chatRoomId }).lean();
  if (!chatRoom) {
    throw new AppError(httpStatus.NOT_FOUND, 'Conversation not found');
  }
  if (!chatRoom.users.includes(authId)) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      'You are not authorized to access media in this conversation',
    );
  }

  const messagesWithMedia = await Message.find({
    chatRoom: chatRoomId,
    isDeleted: { $ne: true },
    deletedFor: { $ne: authId },
    $or: [
      { 'attachments.0': { $exists: true } },
      { content: { $regex: /https?:\/\/[^\s]+/i } },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();

  const images: Array<Record<string, unknown>> = [];
  const files: Array<Record<string, unknown>> = [];
  const links: Array<{
    url: string;
    messageId: string;
    sender: string;
    createdAt: Date;
  }> = [];

  const urlRegex = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;

  for (const msg of messagesWithMedia) {
    for (const att of msg.attachments || []) {
      const entry = {
        ...att,
        messageId: msg.id,
        sender: msg.sender,
        createdAt: msg.createdAt,
      };
      if (att.category === 'image') {
        images.push(entry);
      } else {
        files.push(entry);
      }
    }

    if (msg.content) {
      const matches = msg.content.match(urlRegex);
      if (matches) {
        for (const url of matches) {
          links.push({
            url,
            messageId: msg.id,
            sender: msg.sender,
            createdAt: msg.createdAt as Date,
          });
        }
      }
    }
  }

  return { images, files, links };
};

export const ChatRoomService = {
  createChatRoomIntoDB,
  getChatRoomList,
  getSingleChatRoom,
  getChatRoomMedia,
};
