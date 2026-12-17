import httpStatus from 'http-status';
import catchAsync from '../../utiils/catchAsync';
import sendResponse from '../../utiils/sendResponse';
import { NotificationService } from './notification.service';

const listNotifications = catchAsync(async (req, res) => {
  const userId = (req.user as { userId: string }).userId;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));

  const result = await NotificationService.getNotifications(
    userId,
    page,
    limit,
  );

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Notifications retrieved successfully',
    meta: result.meta,
    data: {
      notifications: result.notifications,
      unreadCount: result.unreadCount,
    },
  });
});

const unreadCount = catchAsync(async (req, res) => {
  const userId = (req.user as { userId: string }).userId;
  const result = await NotificationService.getUnreadCount(userId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Unread notification count fetched',
    data: result,
  });
});

const markRead = catchAsync(async (req, res) => {
  const userId = (req.user as { userId: string }).userId;
  const { id } = req.params;
  const result = await NotificationService.markAsRead(id, userId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Notification marked as read',
    data: result,
  });
});

const markAllRead = catchAsync(async (req, res) => {
  const userId = (req.user as { userId: string }).userId;
  const result = await NotificationService.markAllAsRead(userId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'All notifications marked as read',
    data: result,
  });
});

export const NotificationController = {
  listNotifications,
  unreadCount,
  markRead,
  markAllRead,
};
