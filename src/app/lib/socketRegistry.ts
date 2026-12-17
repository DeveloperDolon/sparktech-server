import type { Server } from 'socket.io';
import type { RedisClientType } from 'redis';

let ioInstance: Server | null = null;
let redisPresenceClient: RedisClientType | null = null;

const ONLINE_USERS_HASH = 'chatflow:online_users';

// Maps userId -> Set of active socket IDs (local instance)
export const userSocketMap = new Map<string, Set<string>>();

export const setSocketIO = (io: Server) => {
  ioInstance = io;
};

export const getSocketIO = (): Server | null => {
  return ioInstance;
};

export const setRedisPresenceClient = (client: RedisClientType | null) => {
  redisPresenceClient = client;
};

export const addUserSocket = async (userId: string, socketId: string) => {
  let sockets = userSocketMap.get(userId);
  if (!sockets) {
    sockets = new Set<string>();
    userSocketMap.set(userId, sockets);
  }
  sockets.add(socketId);

  if (redisPresenceClient?.isOpen) {
    await redisPresenceClient.hIncrBy(ONLINE_USERS_HASH, userId, 1).catch(
      () => undefined,
    );
  }
};

export const removeUserSocket = async (
  userId: string,
  socketId: string,
): Promise<boolean> => {
  const sockets = userSocketMap.get(userId);
  if (sockets) {
    sockets.delete(socketId);
    if (sockets.size === 0) {
      userSocketMap.delete(userId);
    }
  }

  if (redisPresenceClient?.isOpen) {
    try {
      const remaining = await redisPresenceClient.hIncrBy(
        ONLINE_USERS_HASH,
        userId,
        -1,
      );
      if (remaining <= 0) {
        await redisPresenceClient.hDel(ONLINE_USERS_HASH, userId);
        return true;
      }
      return false;
    } catch {
      // Fallback to local state if Redis fails transiently
    }
  }

  const remainingLocal = userSocketMap.get(userId);
  return !remainingLocal || remainingLocal.size === 0;
};

export const isUserConnected = async (userId: string): Promise<boolean> => {
  if (redisPresenceClient?.isOpen) {
    try {
      const count = await redisPresenceClient.hGet(ONLINE_USERS_HASH, userId);
      if (count !== null) {
        return Number(count) > 0;
      }
    } catch {
      // Fallback to local map
    }
  }
  const sockets = userSocketMap.get(userId);
  return Boolean(sockets && sockets.size > 0);
};

export const getOnlineUserIds = async (): Promise<string[]> => {
  if (redisPresenceClient?.isOpen) {
    try {
      const all = await redisPresenceClient.hGetAll(ONLINE_USERS_HASH);
      return Object.entries(all)
        .filter(([, count]) => Number(count) > 0)
        .map(([uid]) => uid);
    } catch {
      // Fallback to local map
    }
  }
  return Array.from(userSocketMap.keys());
};

export const emitToUser = (userId: string, event: string, payload: unknown) => {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit(event, payload);
};

export const emitToRoom = (
  chatRoomId: string,
  event: string,
  payload: unknown,
) => {
  if (!ioInstance) return;
  ioInstance.to(`room:${chatRoomId}`).emit(event, payload);
};
