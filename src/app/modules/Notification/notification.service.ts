import httpStatus from 'http-status';
import AppError from '../../errors/AppError';
import { emitToUser } from '../../lib/socketRegistry';
import { User } from '../User/user.model';
import { TNotificationType } from './notification.interface';
import { Notification } from './notification.model';

const createAndEmitNotification = async (params: {
  recipientId: string;
  actorId: string;
  type: TNotificationType;
  title: string;
  body: string;
  entityId?: string;
  chatRoomId?: string;
}) => {
  const notification = await Notification.create({
    recipientId: params.recipientId,
    actorId: params.actorId,
    type: params.type,
    title: params.title,
    body: params.body,
    entityId: params.entityId || null,
    chatRoomId: params.chatRoomId || null,
  });

  const actor = await User.findOne({ id: params.actorId })
    .select('id name username avatar')
    .lean();

  const unreadCount = await Notification.countDocuments({
    recipientId: params.recipientId,
    isRead: false,
  });

  const payload = {
    ...notification.toObject(),
    actor: actor || null,
    unreadCount,
  };

  emitToUser(params.recipientId, 'notification:new', payload);

  return payload;
};

const getNotifications = async (
  userId: string,
  page = 1,
  limit = 30,
) => {
  const skip = (page - 1) * limit;
  const [items, total, unreadCount] = await Promise.all([
    Notification.find({ recipientId: userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Notification.countDocuments({ recipientId: userId }),
    Notification.countDocuments({ recipientId: userId, isRead: false }),
  ]);

  const actorIds = Array.from(new Set(items.map((n) => n.actorId)));
  const actors = await User.find({ id: { $in: actorIds } })
    .select('id name username avatar')
    .lean();
  const actorMap = new Map(actors.map((a) => [a.id, a]));

  const notifications = items.map((item) => ({
    ...item,
    actor: actorMap.get(item.actorId) || null,
  }));

  return {
    notifications,
    unreadCount,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

const getUnreadCount = async (userId: string) => {
  const unreadCount = await Notification.countDocuments({
    recipientId: userId,
    isRead: false,
  });
  return { unreadCount };
};

const markAsRead = async (notificationId: string, userId: string) => {
  const notification = await Notification.findOneAndUpdate(
    { id: notificationId, recipientId: userId },
    { isRead: true, readAt: new Date() },
    { new: true },
  );

  if (!notification) {
    throw new AppError(httpStatus.NOT_FOUND, 'Notification not found');
  }

  const unreadCount = await Notification.countDocuments({
    recipientId: userId,
    isRead: false,
  });

  return { notification, unreadCount };
};

const markAllAsRead = async (userId: string) => {
  await Notification.updateMany(
    { recipientId: userId, isRead: false },
    { isRead: true, readAt: new Date() },
  );

  return { unreadCount: 0 };
};

export const NotificationService = {
  createAndEmitNotification,
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
};
