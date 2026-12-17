import express from 'express';
import auth from '../../middleware/auth';
import { MessageController } from './message.controller';

const router = express.Router();

router.get('/:chatRoomId/search', auth(), MessageController.searchMessages);
router.get('/:chatRoomId', auth(), MessageController.getMessages);
router.post('/:chatRoomId', auth(), MessageController.sendMessageRest);
router.post('/:chatRoomId/read', auth(), MessageController.markAsRead);
router.patch('/:messageId', auth(), MessageController.editMessage);
router.delete('/:messageId', auth(), MessageController.deleteMessage);
router.post('/:messageId/reaction', auth(), MessageController.toggleReaction);
router.post('/:messageId/pin', auth(), MessageController.togglePin);

export const MessageRoutes = router;
