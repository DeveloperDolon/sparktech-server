import type { Server } from 'socket.io';

let ioInstance: Server | null = null;

// Maps userId -> Set of active socket IDs (supports multi-tab / multi-device)
export const userSocketMap = new Map<string, Set<string>>();

export const setSocketIO = (io: Server) => {
  ioInstance = io;
};

export const getSocketIO = (): Server | null => {
  return ioInstance;
};

export const addUserSocket = (userId: string, socketId: string) => {
  let sockets = userSocketMap.get(userId);
  if (!sockets) {
    sockets = new Set<string>();
    userSocketMap.set(userId, sockets);
  }
  sockets.add(socketId);
};

export const removeUserSocket = (userId: string, socketId: string): boolean => {
  const sockets = userSocketMap.get(userId);
  if (!sockets) return true;
  sockets.delete(socketId);
  if (sockets.size === 0) {
    userSocketMap.delete(userId);
    return true; // user has no more active sockets
  }
  return false;
};

export const isUserConnected = (userId: string): boolean => {
  const sockets = userSocketMap.get(userId);
  return Boolean(sockets && sockets.size > 0);
};

export const getOnlineUserIds = (): string[] => {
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
