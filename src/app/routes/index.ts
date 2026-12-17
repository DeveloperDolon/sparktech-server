import { Router } from 'express';
import { UserRoutes } from '../modules/User/user.routes';
import { ChatRoomRoutes } from '../modules/ChatRoom/chatroom.routes';
import { MessageRoutes } from '../modules/Message/message.routes';
import { FriendRoutes } from '../modules/Friend/friend.routes';
import { AttachmentRoutes } from '../modules/Attachment/attachment.routes';
import { CallRoutes } from '../modules/Call/call.routes';
import { NotificationRoutes } from '../modules/Notification/notification.routes';

const router = Router();

const moduleRoutes = [
  {
    path: '/user',
    router: UserRoutes,
  },
  {
    path: '/chatroom',
    router: ChatRoomRoutes,
  },
  {
    path: '/messages',
    router: MessageRoutes,
  },
  {
    path: '/friends',
    router: FriendRoutes,
  },
  {
    path: '/files',
    router: AttachmentRoutes,
  },
  {
    path: '/calls',
    router: CallRoutes,
  },
  {
    path: '/notifications',
    router: NotificationRoutes,
  },
];

moduleRoutes.forEach((route) => router.use(route.path, route.router));

export default router;
