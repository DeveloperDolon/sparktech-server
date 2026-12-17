import httpStatus from 'http-status';
import catchAsync from '../../utiils/catchAsync';
import sendResponse from '../../utiils/sendResponse';
import { FriendService } from './friend.service';

const sendRequest = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { receiverId } = req.body;
  const result = await FriendService.sendFriendRequest(authId, receiverId);

  return sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: 'Friend request sent successfully',
    data: result,
  });
});

const acceptRequest = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { requestId } = req.params;
  const result = await FriendService.acceptFriendRequest(requestId, authId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Friend request accepted',
    data: result,
  });
});

const rejectRequest = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { requestId } = req.params;
  const result = await FriendService.rejectFriendRequest(requestId, authId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Friend request rejected',
    data: result,
  });
});

const cancelRequest = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { requestId } = req.params;
  const result = await FriendService.cancelFriendRequest(requestId, authId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Friend request cancelled',
    data: result,
  });
});

const listRequests = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const result = await FriendService.getFriendRequests(authId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Friend requests fetched successfully',
    data: result,
  });
});

const listFriends = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const result = await FriendService.getFriendsList(authId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Friends list fetched successfully',
    data: result,
  });
});

const removeFriend = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { friendId } = req.params;
  const result = await FriendService.removeFriend(authId, friendId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Friend removed successfully',
    data: result,
  });
});

export const FriendController = {
  sendRequest,
  acceptRequest,
  rejectRequest,
  cancelRequest,
  listRequests,
  listFriends,
  removeFriend,
};
