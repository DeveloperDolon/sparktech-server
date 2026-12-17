import express from 'express';
import auth from '../../middleware/auth';
import { ChatRoomController } from './chatroom.controller';

const router = express.Router();

router.post('/create', auth(), ChatRoomController.createChatRoom);

router.get('/list', auth(), ChatRoomController.chatRoomList);

router.get('/:chatRoomId/media', auth(), ChatRoomController.chatRoomMedia);

router.get('/:chatRoomId', auth(), ChatRoomController.singleChatRoom);

export const ChatRoomRoutes = router;
