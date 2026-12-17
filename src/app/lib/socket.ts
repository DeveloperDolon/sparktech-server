import { createServer } from 'http';
import { Server } from 'socket.io';
import mongoose from 'mongoose';
import app from '../../app';
import config from '../config';
import { jwtHelpers } from '../helpers/jwtHelpers';
import { User } from '../modules/User/user.model';
import { MessageController } from '../modules/Message/message.controller';
import { MessageService } from '../modules/Message/message.service';
import { CallController } from '../modules/Call/call.controller';
import { CallService } from '../modules/Call/call.service';
import {
  addUserSocket,
  getOnlineUserIds,
  removeUserSocket,
  setSocketIO,
} from './socketRegistry';

const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: config.cors_origins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  },
});

setSocketIO(io);

const extractSocketToken = (handshake: {
  auth?: Record<string, unknown>;
  headers?: Record<string, unknown>;
}): string | null => {
  const authToken = handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.startsWith('Bearer ')
      ? authToken.slice(7).trim()
      : authToken.trim();
  }

  const rawAuthHeader = handshake.headers?.authorization;
  if (typeof rawAuthHeader === 'string' && rawAuthHeader.trim()) {
    return rawAuthHeader.startsWith('Bearer ')
      ? rawAuthHeader.slice(7).trim()
      : rawAuthHeader.trim();
  }

  const rawCookie = handshake.headers?.cookie;
  if (typeof rawCookie === 'string') {
    const parsed = parseCookies(rawCookie);
    if (parsed.accessToken) return parsed.accessToken;
  }

  return null;
};

function parseCookies(cookieHeader: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    if (key) result[key] = val;
  }
  return result;
}

io.use(async (socket, next) => {
  try {
    const token = extractSocketToken(socket.handshake);
    if (!token) {
      return next(new Error('Unauthorized: Authentication token missing'));
    }

    const decoded = jwtHelpers.verifyToken(token, config.jwt_secret);
    if (!decoded?.userId) {
      return next(new Error('Unauthorized: Invalid token'));
    }

    const user = await User.findOne({ id: decoded.userId }).select(
      'id name username availability',
    );
    if (!user) {
      return next(new Error('Unauthorized: User not found'));
    }

    socket.data.userId = user.id;
    socket.data.userName = user.name;
    return next();
  } catch {
    return next(new Error('Unauthorized: Invalid or expired token'));
  }
});

const broadcastOnlineUsers = async () => {
  const onlineIds = getOnlineUserIds();
  const onlineUsersList = await User.find({
    id: { $in: onlineIds },
  })
    .select(
      'id name username email avatar bio customStatus status availability isOnline lastActive lastSeen',
    )
    .lean();

  for (const uid of onlineIds) {
    io.to(`user:${uid}`).emit('getOnlineUsers', {
      users: onlineUsersList.filter((u) => u.id !== uid),
    });
  }
};

io.on('connection', async (socket) => {
  const userId = socket.data.userId as string;

  addUserSocket(userId, socket.id);
  socket.join(`user:${userId}`);

  const userDoc = await User.findOne({ id: userId });
  const effectiveStatus =
    userDoc?.availability && userDoc.availability !== 'offline'
      ? userDoc.availability
      : 'online';

  await User.updateOne(
    { id: userId },
    {
      isOnline: true,
      status: effectiveStatus,
      lastActive: new Date(),
      lastSeen: new Date(),
    },
  );

  // Deliver any messages that arrived while user was offline
  await MessageService.markPendingMessagesDeliveredForUser(userId);

  // Register messaging & WebRTC calling handlers
  MessageController.messageFunction(socket);
  CallController.registerCallSocketHandlers(socket);

  io.emit('presence:update', {
    userId,
    isOnline: true,
    status: effectiveStatus,
    availability: userDoc?.availability || 'online',
    lastSeen: new Date(),
  });
  await broadcastOnlineUsers();

  socket.on('disconnect', async () => {
    const allSocketsGone = removeUserSocket(userId, socket.id);

    if (allSocketsGone && mongoose.connection.readyState === 1) {
      const now = new Date();
      await User.updateOne(
        { id: userId },
        {
          isOnline: false,
          status: 'offline',
          lastActive: now,
          lastSeen: now,
        },
      ).catch(() => undefined);

      await CallService.cleanupActiveCallsForDisconnectedUser(userId).catch(
        () => undefined,
      );

      io.emit('presence:update', {
        userId,
        isOnline: false,
        status: 'offline',
        lastSeen: now,
      });
      await broadcastOnlineUsers().catch(() => undefined);
    }
  });
});

export { io, httpServer };
