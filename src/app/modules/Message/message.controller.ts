import type { Socket } from 'socket.io';
import httpStatus from 'http-status';
import catchAsync from '../../utiils/catchAsync';
import sendResponse from '../../utiils/sendResponse';
import { emitToUser } from '../../lib/socketRegistry';
import { ChatRoom } from '../ChatRoom/chatroom.model';
import { MessageService } from './message.service';

const messageFunction = (socket: Socket) => {
  const authId = socket.data.userId as string;

  socket.on(
    'message',
    async (
      data: {
        userId?: string;
        receiverId?: string;
        message?: string;
        content?: string;
        roomId?: string;
        chatRoomId?: string;
        attachmentIds?: string[];
        replyTo?: string | null;
      },
      ack?: (res: { success: boolean; data?: unknown; error?: string }) => void,
    ) => {
      try {
        const chatRoomId = data.chatRoomId || data.roomId || '';
        const content = data.content ?? data.message ?? '';
        const receiverId = data.receiverId || data.userId;

        const saved = await MessageService.sendMessage({
          senderId: authId,
          chatRoomId,
          receiverId,
          content,
          attachmentIds: data.attachmentIds,
          replyTo: data.replyTo,
        });

        if (typeof ack === 'function') {
          ack({ success: true, data: saved });
        }
      } catch (err) {
        const errMsg =
          err instanceof Error ? err.message : 'Failed to send message';
        socket.emit('message:error', { message: errMsg });
        if (typeof ack === 'function') {
          ack({ success: false, error: errMsg });
        }
      }
    },
  );

  socket.on(
    'messageSeen',
    async (data: { messageId?: string; chatRoomId: string }) => {
      try {
        if (!data?.chatRoomId) return;
        if (data.messageId) {
          await MessageService.markSingleMessageAsSeen(
            data.messageId,
            data.chatRoomId,
            authId,
          );
        } else {
          await MessageService.markConversationAsRead(data.chatRoomId, authId);
        }
      } catch (err) {
        console.error('messageSeen error:', err);
      }
    },
  );

  socket.on('conversation:read', async (data: { chatRoomId: string }) => {
    try {
      if (!data?.chatRoomId) return;
      await MessageService.markConversationAsRead(data.chatRoomId, authId);
    } catch (err) {
      console.error('conversation:read error:', err);
    }
  });

  socket.on(
    'typing:start',
    async (data: { chatRoomId: string; receiverId?: string }) => {
      if (!data?.chatRoomId) return;
      let targetId = data.receiverId;
      if (!targetId) {
        const room = await ChatRoom.findOne({ id: data.chatRoomId }).lean();
        if (!room || !room.users.includes(authId)) return;
        targetId = room.users.find((u) => u !== authId);
      }
      if (targetId) {
        emitToUser(targetId, 'typing:start', {
          chatRoomId: data.chatRoomId,
          userId: authId,
        });
      }
    },
  );

  socket.on(
    'typing:stop',
    async (data: { chatRoomId: string; receiverId?: string }) => {
      if (!data?.chatRoomId) return;
      let targetId = data.receiverId;
      if (!targetId) {
        const room = await ChatRoom.findOne({ id: data.chatRoomId }).lean();
        if (!room || !room.users.includes(authId)) return;
        targetId = room.users.find((u) => u !== authId);
      }
      if (targetId) {
        emitToUser(targetId, 'typing:stop', {
          chatRoomId: data.chatRoomId,
          userId: authId,
        });
      }
    },
  );
};

// REST Controllers
const getMessages = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { chatRoomId } = req.params;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));
  const before = req.query.before as string | undefined;

  const result = await MessageService.getMessages({
    chatRoomId,
    userId: authId,
    page,
    limit,
    before,
  });

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Messages fetched successfully',
    data: result,
  });
});

const searchMessages = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { chatRoomId } = req.params;
  const q = String(req.query.q || '');

  const result = await MessageService.searchMessages(chatRoomId, authId, q);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Message search results',
    data: result,
  });
});

const sendMessageRest = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { chatRoomId } = req.params;
  const { content, receiverId, attachmentIds, replyTo } = req.body;

  const result = await MessageService.sendMessage({
    senderId: authId,
    chatRoomId,
    receiverId,
    content,
    attachmentIds,
    replyTo,
  });

  return sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: 'Message sent successfully',
    data: result,
  });
});

const markAsRead = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { chatRoomId } = req.params;
  const result = await MessageService.markConversationAsRead(
    chatRoomId,
    authId,
  );

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Messages marked as read',
    data: result,
  });
});

const editMessage = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { messageId } = req.params;
  const { content } = req.body;

  const result = await MessageService.editMessage(messageId, authId, content);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Message edited successfully',
    data: result,
  });
});

const deleteMessage = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { messageId } = req.params;
  const mode = req.query.mode === 'me' ? 'me' : 'everyone';

  const result = await MessageService.deleteMessage(messageId, authId, mode);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Message deleted successfully',
    data: result,
  });
});

const toggleReaction = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { messageId } = req.params;
  const { emoji } = req.body;

  const result = await MessageService.toggleReaction(messageId, authId, emoji);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Reaction updated successfully',
    data: result,
  });
});

const togglePin = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { messageId } = req.params;

  const result = await MessageService.togglePinMessage(messageId, authId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: result.isPinned ? 'Message pinned' : 'Message unpinned',
    data: result,
  });
});

export const MessageController = {
  messageFunction,
  getMessages,
  searchMessages,
  sendMessageRest,
  markAsRead,
  editMessage,
  deleteMessage,
  toggleReaction,
  togglePin,
};
