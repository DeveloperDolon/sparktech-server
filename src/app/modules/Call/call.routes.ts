import express from 'express';
import auth from '../../middleware/auth';
import { CallController } from './call.controller';

const router = express.Router();

router.get('/ice-servers', auth(), CallController.getIceServers);
router.get('/history', auth(), CallController.getCallHistory);
router.get('/room/:chatRoomId', auth(), CallController.getRoomCallHistory);

export const CallRoutes = router;
