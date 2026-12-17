import express from 'express';
import auth from '../../middleware/auth';
import { NotificationController } from './notification.controller';

const router = express.Router();

router.get('/', auth(), NotificationController.listNotifications);
router.get('/unread-count', auth(), NotificationController.unreadCount);
router.patch('/read-all', auth(), NotificationController.markAllRead);
router.patch('/:id/read', auth(), NotificationController.markRead);

export const NotificationRoutes = router;
