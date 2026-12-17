import httpStatus from 'http-status';
import AppError from '../../errors/AppError';
import {
  emitToUser,
  isUserConnected,
} from '../../lib/socketRegistry';
import { Attachment } from '../Attachment/attachment.model';
import { ChatRoom } from '../ChatRoom/chatroom.model';
import { NotificationService } from '../Notification/notification.service';
import { User } from '../User/user.model';
import {
  TMessageAttachmentRef,
  TMessageType,
} from './message.interface';
import { Message } from './message.model';

const verifyRoomAccess = async (chatRoomId: string, userId: string) => {
  const room = await ChatRoom.findOne({ id: chatRoomId });
  if (!room) {
    throw new AppError(httpStatus.NOT_FOUND, 'Conversation not found');
  }
  if (!room.users.includes(userId)) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      'You are not authorized to access this conversation',
    );
  }
  return room;
};

const attachReplySnapshots = async <
  T extends { replyTo?: string | null },
>(
  messages: T[],
) => {
  const replyIds = Array.from(
    new Set(
      messages
        .map((m) => m.replyTo)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  if (replyIds.length === 0) {
    return messages.map((m) => ({ ...m, replyToMessage: null }));
  }

  const replyDocs = await Message.find({ id: { $in: replyIds } })
    .select('id sender content messageType attachments isDeleted createdAt')
    .lean();
  const replyMap = new Map(replyDocs.map((r) => [r.id, r]));

  return messages.map((m) => ({
    ...m,
    replyToMessage: m.replyTo ? replyMap.get(m.replyTo) || null : null,
  }));
};

const sendMessage = async (params: {
  senderId: string;
  chatRoomId: string;
  receiverId?: string;
  content?: string;
  attachmentIds?: string[];
  replyTo?: string | null;
  messageType?: TMessageType;
}) => {
  const { senderId, chatRoomId, content = '', attachmentIds = [], replyTo } =
    params;

  const room = await verifyRoomAccess(chatRoomId, senderId);
  const resolvedReceiverId =
    params.receiverId ||
    room.users.find((u) => u !== senderId) ||
    '';

  if (!resolvedReceiverId || !room.users.includes(resolvedReceiverId)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      'Invalid recipient for this conversation',
    );
  }

  const trimmedContent = content.trim();
  if (!trimmedContent && attachmentIds.length === 0) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      'Message content or attachment is required',
    );
  }

  let attachments: TMessageAttachmentRef[] = [];
  if (attachmentIds.length > 0) {
    const docs = await Attachment.find({
      id: { $in: attachmentIds },
      uploaderId: senderId,
    });
    if (docs.length !== attachmentIds.length) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        'One or more attachments are invalid or unauthorized',
      );
    }

    // Bind attachments to this chatRoom if not already bound
    await Attachment.updateMany(
      { id: { $in: attachmentIds }, chatRoomId: null },
      { chatRoomId },
    );

    attachments = docs.map((att) => ({
      id: att.id,
      originalName: att.originalName,
      mimeType: att.mimeType,
      size: att.size,
      category: att.category,
      url: `/files/${att.id}`,
    }));
  }

  let resolvedType: TMessageType = params.messageType || 'text';
  if (!params.messageType && attachments.length > 0) {
    resolvedType = attachments.every((a) => a.category === 'image')
      ? 'image'
      : 'file';
  }

  let replyToMessage = null;
  if (replyTo) {
    const refMsg = await Message.findOne({ id: replyTo, chatRoom: chatRoomId })
      .select('id sender content messageType attachments isDeleted createdAt')
      .lean();
    if (refMsg) {
      replyToMessage = refMsg;
    }
  }

  const receiverOnline = await isUserConnected(resolvedReceiverId);
  const now = new Date();

  const newMessage = await Message.create({
    chatRoom: chatRoomId,
    content: trimmedContent,
    sender: senderId,
    receiverId: resolvedReceiverId,
    messageType: resolvedType,
    attachments,
    replyTo: replyToMessage ? replyToMessage.id : null,
    status: receiverOnline ? 'delivered' : 'sent',
    deliveredAt: receiverOnline ? now : null,
    isSeen: false,
  });

  await ChatRoom.updateOne(
    { id: chatRoomId },
    {
      lastMessage: newMessage.id,
      lastMessageAt: now,
    },
  );

  const enrichedMessage = {
    ...newMessage.toObject(),
    replyToMessage,
  };

  // Notify receiver in real time
  emitToUser(resolvedReceiverId, 'message', enrichedMessage);
  emitToUser(resolvedReceiverId, 'chatroom:updated', {
    chatRoomId,
    latestMessage: enrichedMessage,
  });

  // Confirm to sender (with delivery status if receiver is online)
  emitToUser(senderId, 'message:sent', enrichedMessage);
  emitToUser(senderId, 'chatroom:updated', {
    chatRoomId,
    latestMessage: enrichedMessage,
  });

  // Persistent notification for incoming message
  const senderUser = await User.findOne({ id: senderId })
    .select('name username')
    .lean();
  const previewText = trimmedContent
    ? trimmedContent.slice(0, 80)
    : attachments.length > 0
      ? `Sent ${attachments.length} attachment(s)`
      : 'Sent a message';

  await NotificationService.createAndEmitNotification({
    recipientId: resolvedReceiverId,
    actorId: senderId,
    type: 'message',
    title: `New message from ${senderUser?.name || 'Contact'}`,
    body: previewText,
    entityId: newMessage.id,
    chatRoomId,
  });

  return enrichedMessage;
};

const getMessages = async (params: {
  chatRoomId: string;
  userId: string;
  page?: number;
  limit?: number;
  before?: string;
}) => {
  const { chatRoomId, userId, page = 1, limit = 30, before } = params;
  await verifyRoomAccess(chatRoomId, userId);

  const baseFilter: Record<string, unknown> = {
    chatRoom: chatRoomId,
    deletedFor: { $ne: userId },
  };

  if (before) {
    const beforeDate = new Date(before);
    if (!Number.isNaN(beforeDate.getTime())) {
      baseFilter.createdAt = { $lt: beforeDate };
    }
  }

  const skip = before ? 0 : (page - 1) * limit;

  const [docsDesc, total] = await Promise.all([
    Message.find(baseFilter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Message.countDocuments({
      chatRoom: chatRoomId,
      deletedFor: { $ne: userId },
    }),
  ]);

  const messages = await attachReplySnapshots(docsDesc.reverse());

  return {
    messages,
    hasMore: before ? docsDesc.length === limit : skip + messages.length < total,
    total,
  };
};

const searchMessages = async (
  chatRoomId: string,
  userId: string,
  queryText: string,
) => {
  await verifyRoomAccess(chatRoomId, userId);
  const trimmed = queryText.trim();
  if (!trimmed) return [];

  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const docs = await Message.find({
    chatRoom: chatRoomId,
    isDeleted: { $ne: true },
    deletedFor: { $ne: userId },
    content: { $regex: new RegExp(escaped, 'i') },
  })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  return attachReplySnapshots(docs);
};

const markConversationAsRead = async (chatRoomId: string, userId: string) => {
  await verifyRoomAccess(chatRoomId, userId);

  const unreadMessages = await Message.find({
    chatRoom: chatRoomId,
    receiverId: userId,
    isSeen: false,
  })
    .select('id sender')
    .lean();

  if (unreadMessages.length === 0) {
    return { updatedCount: 0, messageIds: [] };
  }

  const now = new Date();
  const messageIds = unreadMessages.map((m) => m.id);

  await Message.updateMany(
    { id: { $in: messageIds } },
    {
      isSeen: true,
      status: 'read',
      readBy: userId,
      readAt: now,
      $setOnInsert: {},
    },
  );

  // Also ensure deliveredAt is populated if it wasn't
  await Message.updateMany(
    { id: { $in: messageIds }, deliveredAt: null },
    { deliveredAt: now },
  );

  const senders = Array.from(new Set(unreadMessages.map((m) => m.sender)));
  for (const senderId of senders) {
    emitToUser(senderId, 'message:seen', {
      chatRoomId,
      messageIds,
      seenBy: userId,
      readAt: now,
    });
  }

  emitToUser(userId, 'chatroom:read', { chatRoomId, messageIds });

  return { updatedCount: messageIds.length, messageIds };
};

const markSingleMessageAsSeen = async (
  messageId: string,
  chatRoomId: string,
  userId: string,
) => {
  await verifyRoomAccess(chatRoomId, userId);
  const message = await Message.findOne({ id: messageId, chatRoom: chatRoomId });
  if (!message) {
    throw new AppError(httpStatus.NOT_FOUND, 'Message not found');
  }
  if (message.receiverId !== userId) {
    return message;
  }

  const now = new Date();
  const updated = await Message.findOneAndUpdate(
    { id: messageId },
    {
      isSeen: true,
      status: 'read',
      readBy: userId,
      readAt: now,
      deliveredAt: message.deliveredAt || now,
    },
    { new: true },
  );

  if (message.sender) {
    emitToUser(message.sender, 'message:seen', {
      chatRoomId,
      messageId: message.id,
      messageIds: [message.id],
      seenBy: userId,
      readAt: now,
    });
  }

  return updated;
};

const editMessage = async (
  messageId: string,
  userId: string,
  newContent: string,
) => {
  const trimmed = newContent.trim();
  if (!trimmed) {
    throw new AppError(httpStatus.BAD_REQUEST, 'Message content cannot be empty');
  }

  const message = await Message.findOne({ id: messageId });
  if (!message) {
    throw new AppError(httpStatus.NOT_FOUND, 'Message not found');
  }
  if (message.sender !== userId) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      'You can only edit your own messages',
    );
  }
  if (message.isDeleted) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      'Cannot edit a deleted message',
    );
  }

  message.content = trimmed;
  message.isEdited = true;
  message.editedAt = new Date();
  await message.save();

  const room = await ChatRoom.findOne({ id: message.chatRoom }).lean();
  const payload = message.toObject();
  for (const participantId of room?.users || [message.sender, message.receiverId]) {
    if (participantId) {
      emitToUser(participantId, 'message:edited', payload);
    }
  }

  return payload;
};

const deleteMessage = async (
  messageId: string,
  userId: string,
  mode: 'everyone' | 'me' = 'everyone',
) => {
  const message = await Message.findOne({ id: messageId });
  if (!message) {
    throw new AppError(httpStatus.NOT_FOUND, 'Message not found');
  }

  const room = await verifyRoomAccess(message.chatRoom, userId);

  if (mode === 'me') {
    await Message.updateOne(
      { id: messageId },
      { $addToSet: { deletedFor: userId } },
    );
    return { id: messageId, mode: 'me', chatRoom: message.chatRoom };
  }

  if (message.sender !== userId) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      'You can only delete your own messages for everyone',
    );
  }

  message.isDeleted = true;
  message.deletedAt = new Date();
  message.content = 'This message was deleted';
  message.attachments = [];
  message.isPinned = false;
  await message.save();

  const payload = {
    id: message.id,
    chatRoom: message.chatRoom,
    isDeleted: true,
    deletedAt: message.deletedAt,
    content: message.content,
    mode: 'everyone',
  };

  for (const participantId of room.users) {
    emitToUser(participantId, 'message:deleted', payload);
  }

  return payload;
};

const toggleReaction = async (
  messageId: string,
  userId: string,
  emoji: string,
) => {
  if (!emoji || emoji.length > 16) {
    throw new AppError(httpStatus.BAD_REQUEST, 'Valid emoji is required');
  }

  const message = await Message.findOne({ id: messageId });
  if (!message) {
    throw new AppError(httpStatus.NOT_FOUND, 'Message not found');
  }
  const room = await verifyRoomAccess(message.chatRoom, userId);

  const existingIndex = message.reactions.findIndex(
    (r) => r.userId === userId && r.emoji === emoji,
  );

  if (existingIndex >= 0) {
    message.reactions.splice(existingIndex, 1);
  } else {
    message.reactions.push({ userId, emoji, createdAt: new Date() });
  }

  await message.save();

  const payload = {
    messageId: message.id,
    chatRoom: message.chatRoom,
    reactions: message.reactions,
  };

  for (const participantId of room.users) {
    emitToUser(participantId, 'message:reaction', payload);
  }

  return payload;
};

const togglePinMessage = async (messageId: string, userId: string) => {
  const message = await Message.findOne({ id: messageId });
  if (!message) {
    throw new AppError(httpStatus.NOT_FOUND, 'Message not found');
  }
  if (message.isDeleted) {
    throw new AppError(httpStatus.BAD_REQUEST, 'Cannot pin a deleted message');
  }

  const room = await verifyRoomAccess(message.chatRoom, userId);
  const nextPinned = !message.isPinned;

  message.isPinned = nextPinned;
  message.pinnedBy = nextPinned ? userId : null;
  message.pinnedAt = nextPinned ? new Date() : null;
  await message.save();

  if (nextPinned) {
    await ChatRoom.updateOne(
      { id: room.id },
      { $addToSet: { pinnedMessages: message.id } },
    );
  } else {
    await ChatRoom.updateOne(
      { id: room.id },
      { $pull: { pinnedMessages: message.id } },
    );
  }

  const payload = {
    message: message.toObject(),
    chatRoom: room.id,
    isPinned: nextPinned,
  };

  for (const participantId of room.users) {
    emitToUser(participantId, 'message:pinned', payload);
  }

  return payload;
};

const markPendingMessagesDeliveredForUser = async (userId: string) => {
  const pending = await Message.find({
    receiverId: userId,
    status: 'sent',
  })
    .select('id sender chatRoom')
    .lean();

  if (pending.length === 0) return;

  const now = new Date();
  const ids = pending.map((m) => m.id);
  await Message.updateMany(
    { id: { $in: ids } },
    { status: 'delivered', deliveredAt: now },
  );

  // Group by sender+chatRoom
  const grouped = new Map<string, { sender: string; chatRoom: string; messageIds: string[] }>();
  for (const m of pending) {
    const key = `${m.sender}:${m.chatRoom}`;
    const entry = grouped.get(key) || {
      sender: m.sender,
      chatRoom: m.chatRoom,
      messageIds: [],
    };
    entry.messageIds.push(m.id);
    grouped.set(key, entry);
  }

  for (const item of grouped.values()) {
    emitToUser(item.sender, 'message:delivered', {
      chatRoomId: item.chatRoom,
      messageIds: item.messageIds,
      deliveredTo: userId,
      deliveredAt: now,
    });
  }
};

export const MessageService = {
  sendMessage,
  getMessages,
  searchMessages,
  markConversationAsRead,
  markSingleMessageAsSeen,
  editMessage,
  deleteMessage,
  toggleReaction,
  togglePinMessage,
  markPendingMessagesDeliveredForUser,
};
