import { createServer, Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { createClient } from 'redis';
import { createAdapter } from '@socket.io/redis-adapter';
import mongoose from 'mongoose';
import app, { isOriginAllowed } from '../../app';
import config from '../config';
import { connectDB } from '../DB/connect';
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
  setRedisPresenceClient,
  setSocketIO,
} from './socketRegistry';

type GlobalSocketState = {
  __chatflowHttpServer?: HttpServer;
  __chatflowIo?: Server;
  __chatflowAdapterPromise?: Promise<void>;
};

const globalState = globalThis as unknown as GlobalSocketState;

const httpServer =
  globalState.__chatflowHttpServer || createServer(app);
globalState.__chatflowHttpServer = httpServer;

let io: Server;

if (globalState.__chatflowIo) {
  io = globalState.__chatflowIo;
} else {
  io = new Server(httpServer, {
    path: '/socket.io/',
    cors: {
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          callback(null, true);
        } else {
          console.warn(`[Socket.IO CORS] Rejected origin: ${origin}`);
          callback(new Error(`Origin ${origin} not allowed by CORS`));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    },
    transports: ['websocket', 'polling'],
    pingInterval: 25000,
    pingTimeout: 20000,
  });

  globalState.__chatflowIo = io;
  console.log('[Socket.IO] Server initialized on path /socket.io/');

  io.engine.on('connection_error', (err) => {
    console.error('[Socket.IO Engine] Connection error:', {
      code: err.code,
      message: err.message,
      url: err.req?.url,
      origin: err.req?.headers?.origin,
    });
  });

  registerSocketHandlers(io);
}

setSocketIO(io);

export async function ensureSocketAdapter(): Promise<void> {
  if (!config.redis_url) return;
  if (globalState.__chatflowAdapterPromise) {
    return globalState.__chatflowAdapterPromise;
  }

  globalState.__chatflowAdapterPromise = (async () => {
    try {
      const pubClient = createClient({ url: config.redis_url });
      const subClient = pubClient.duplicate();

      pubClient.on('error', (err) => {
        console.error('[Redis Pub] Error:', err.message);
      });
      subClient.on('error', (err) => {
        console.error('[Redis Sub] Error:', err.message);
      });

      await Promise.all([pubClient.connect(), subClient.connect()]);
      io.adapter(createAdapter(pubClient, subClient));
      setRedisPresenceClient(pubClient as unknown as Parameters<typeof setRedisPresenceClient>[0]);
      console.log('[Socket.IO] Redis adapter & distributed presence connected');
    } catch (err) {
      globalState.__chatflowAdapterPromise = undefined;
      console.error(
        '[Socket.IO] Failed connecting Redis adapter, falling back to local memory:',
        err instanceof Error ? err.message : err,
      );
    }
  })();

  return globalState.__chatflowAdapterPromise;
}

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

const broadcastOnlineUsers = async (socketIo: Server) => {
  const onlineIds = await getOnlineUserIds();
  const onlineUsersList = await User.find({
    id: { $in: onlineIds },
  })
    .select(
      'id name username email avatar bio customStatus status availability isOnline lastActive lastSeen',
    )
    .lean();

  for (const uid of onlineIds) {
    socketIo.to(`user:${uid}`).emit('getOnlineUsers', {
      users: onlineUsersList.filter((u) => u.id !== uid),
    });
  }
};

function registerSocketHandlers(socketIo: Server) {
  socketIo.use(async (socket, next) => {
    try {
      await connectDB();
      await ensureSocketAdapter();

      const token = extractSocketToken(socket.handshake);
      if (!token) {
        console.warn('[Socket.IO Auth] Rejected connection: missing token', {
          socketId: socket.id,
        });
        return next(new Error('Unauthorized: Authentication token missing'));
      }

      const decoded = jwtHelpers.verifyToken(token, config.jwt_secret);
      if (!decoded?.userId) {
        console.warn('[Socket.IO Auth] Rejected connection: invalid payload', {
          socketId: socket.id,
        });
        return next(new Error('Unauthorized: Invalid token'));
      }

      const user = await User.findOne({ id: decoded.userId }).select(
        'id name username availability',
      );
      if (!user) {
        console.warn('[Socket.IO Auth] Rejected connection: user not found', {
          userId: decoded.userId,
        });
        return next(new Error('Unauthorized: User not found'));
      }

      socket.data.userId = user.id;
      socket.data.userName = user.name;
      return next();
    } catch (err) {
      console.warn('[Socket.IO Auth] Authentication failed:', {
        socketId: socket.id,
        error: err instanceof Error ? err.message : 'Unknown error',
      });
      return next(new Error('Unauthorized: Invalid or expired token'));
    }
  });

  socketIo.on('connection', async (socket) => {
    const userId = socket.data.userId as string;

    await addUserSocket(userId, socket.id);
    const userRoom = `user:${userId}`;
    await socket.join(userRoom);

    console.log('[Socket.IO] Client connected', {
      socketId: socket.id,
      userId,
      room: userRoom,
      transport: socket.conn.transport.name,
    });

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

    socketIo.emit('presence:update', {
      userId,
      isOnline: true,
      status: effectiveStatus,
      availability: userDoc?.availability || 'online',
      lastSeen: new Date(),
    });
    await broadcastOnlineUsers(socketIo);

    socket.on('error', (err) => {
      console.error('[Socket.IO] Socket error:', {
        socketId: socket.id,
        userId,
        message: err instanceof Error ? err.message : String(err),
      });
    });

    socket.on('disconnect', async (reason) => {
      console.log('[Socket.IO] Client disconnected', {
        socketId: socket.id,
        userId,
        reason,
      });

      const allSocketsGone = await removeUserSocket(userId, socket.id);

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

        socketIo.emit('presence:update', {
          userId,
          isOnline: false,
          status: 'offline',
          lastSeen: now,
        });
        await broadcastOnlineUsers(socketIo).catch(() => undefined);
      }
    });
  });
}

export { io, httpServer };
