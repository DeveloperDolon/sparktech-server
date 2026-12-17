import type { Socket } from 'socket.io';
import httpStatus from 'http-status';
import catchAsync from '../../utiils/catchAsync';
import sendResponse from '../../utiils/sendResponse';
import { emitToUser } from '../../lib/socketRegistry';
import { TCallType } from './call.interface';
import { CallService } from './call.service';

const registerCallSocketHandlers = (socket: Socket) => {
  const authId = socket.data.userId as string;

  socket.on(
    'call:initiate',
    async (
      data: { calleeId: string; chatRoomId?: string; callType: TCallType },
      ack?: (res: { success: boolean; data?: unknown; error?: string }) => void,
    ) => {
      try {
        console.log('[Call Signaling] call:initiate', {
          callerId: authId,
          calleeId: data.calleeId,
          callType: data.callType || 'audio',
        });
        const result = await CallService.initiateCall({
          callerId: authId,
          calleeId: data.calleeId,
          chatRoomId: data.chatRoomId,
          callType: data.callType || 'audio',
        });
        if (typeof ack === 'function') {
          ack({ success: true, data: result });
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to initiate call';
        console.warn('[Call Signaling] call:initiate failed', {
          callerId: authId,
          error: message,
        });
        if (typeof ack === 'function') {
          ack({ success: false, error: message });
        }
      }
    },
  );

  socket.on(
    'call:accept',
    async (
      data: { callId: string },
      ack?: (res: { success: boolean; data?: unknown; error?: string }) => void,
    ) => {
      try {
        console.log('[Call Signaling] call:accept', {
          callId: data.callId,
          userId: authId,
        });
        const result = await CallService.acceptCall(data.callId, authId);
        if (typeof ack === 'function') {
          ack({ success: true, data: result });
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to accept call';
        if (typeof ack === 'function') {
          ack({ success: false, error: message });
        }
      }
    },
  );

  socket.on(
    'call:reject',
    async (
      data: { callId: string; reason?: string },
      ack?: (res: { success: boolean; data?: unknown; error?: string }) => void,
    ) => {
      try {
        console.log('[Call Signaling] call:reject', {
          callId: data.callId,
          userId: authId,
          reason: data.reason,
        });
        const result = await CallService.rejectCall(
          data.callId,
          authId,
          data.reason,
        );
        if (typeof ack === 'function') {
          ack({ success: true, data: result });
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to reject call';
        if (typeof ack === 'function') {
          ack({ success: false, error: message });
        }
      }
    },
  );

  socket.on(
    'call:end',
    async (
      data: { callId: string; reason?: string },
      ack?: (res: { success: boolean; data?: unknown; error?: string }) => void,
    ) => {
      try {
        console.log('[Call Signaling] call:end', {
          callId: data.callId,
          userId: authId,
          reason: data.reason,
        });
        const result = await CallService.endCall(
          data.callId,
          authId,
          data.reason,
        );
        if (typeof ack === 'function') {
          ack({ success: true, data: result });
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to end call';
        if (typeof ack === 'function') {
          ack({ success: false, error: message });
        }
      }
    },
  );

  socket.on(
    'call:offer',
    async (data: { callId: string; targetUserId: string; sdp: unknown }) => {
      const call = await CallService.verifyCallParticipant(data.callId, authId);
      if (!call) return;
      const peerId = call.callerId === authId ? call.calleeId : call.callerId;
      console.log('[Call Signaling] call:offer relayed', {
        callId: data.callId,
        from: authId,
        to: peerId,
      });
      emitToUser(peerId, 'call:offer', {
        callId: data.callId,
        fromUserId: authId,
        sdp: data.sdp,
      });
    },
  );

  socket.on(
    'call:answer',
    async (data: { callId: string; targetUserId: string; sdp: unknown }) => {
      const call = await CallService.verifyCallParticipant(data.callId, authId);
      if (!call) return;
      const peerId = call.callerId === authId ? call.calleeId : call.callerId;
      console.log('[Call Signaling] call:answer relayed', {
        callId: data.callId,
        from: authId,
        to: peerId,
      });
      emitToUser(peerId, 'call:answer', {
        callId: data.callId,
        fromUserId: authId,
        sdp: data.sdp,
      });
    },
  );

  socket.on(
    'call:ice-candidate',
    async (data: { callId: string; targetUserId: string; candidate: unknown }) => {
      const call = await CallService.verifyCallParticipant(data.callId, authId);
      if (!call) return;
      const peerId = call.callerId === authId ? call.calleeId : call.callerId;
      emitToUser(peerId, 'call:ice-candidate', {
        callId: data.callId,
        fromUserId: authId,
        candidate: data.candidate,
      });
    },
  );

  socket.on(
    'call:media-state',
    async (data: {
      callId: string;
      audioEnabled: boolean;
      videoEnabled: boolean;
    }) => {
      const call = await CallService.verifyCallParticipant(data.callId, authId);
      if (!call) return;
      const peerId = call.callerId === authId ? call.calleeId : call.callerId;
      emitToUser(peerId, 'call:media-state', {
        callId: data.callId,
        fromUserId: authId,
        audioEnabled: data.audioEnabled,
        videoEnabled: data.videoEnabled,
      });
    },
  );
};

// REST Endpoints
const getIceServers = catchAsync(async (_req, res) => {
  const iceServers = CallService.getIceServers();
  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'ICE servers fetched successfully',
    data: { iceServers },
  });
});

const getCallHistory = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));

  const result = await CallService.getCallHistory(authId, page, limit);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Call history fetched successfully',
    meta: result.meta,
    data: result.calls,
  });
});

const getRoomCallHistory = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { chatRoomId } = req.params;
  const calls = await CallService.getRoomCallHistory(chatRoomId, authId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Conversation call history fetched successfully',
    data: calls,
  });
});

export const CallController = {
  registerCallSocketHandlers,
  getIceServers,
  getCallHistory,
  getRoomCallHistory,
};
