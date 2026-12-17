import express from 'express';
import auth from '../../middleware/auth';
import validateRequest from '../../utiils/validateRequest';
import { FriendController } from './friend.controller';
import { FriendValidation } from './friend.validation';

const router = express.Router();

router.get('/', auth(), FriendController.listFriends);
router.get('/requests', auth(), FriendController.listRequests);
router.post(
  '/request',
  auth(),
  validateRequest(FriendValidation.sendRequestValidation),
  FriendController.sendRequest,
);
router.post(
  '/request/:requestId/accept',
  auth(),
  FriendController.acceptRequest,
);
router.post(
  '/request/:requestId/reject',
  auth(),
  FriendController.rejectRequest,
);
router.delete(
  '/request/:requestId',
  auth(),
  FriendController.cancelRequest,
);
router.delete('/:friendId', auth(), FriendController.removeFriend);

export const FriendRoutes = router;
