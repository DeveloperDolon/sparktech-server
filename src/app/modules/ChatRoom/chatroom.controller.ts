import httpStatus from 'http-status';
import catchAsync from '../../utiils/catchAsync';
import sendResponse from '../../utiils/sendResponse';
import { ChatRoomService } from './chatroom.service';

const createChatRoom = catchAsync(async (req, res) => {
  const result = await ChatRoomService.createChatRoomIntoDB(req);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    message: 'Chat room created successfully!',
    success: true,
    data: result,
  });
});

const chatRoomList = catchAsync(async (req, res) => {
  const authId = (req?.user as { userId: string })?.userId;
  const search = String(req.query.q || '');
  const result = await ChatRoomService.getChatRoomList(authId, search);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    message: 'Chat room list retrieved successfully!',
    success: true,
    data: result,
  });
});

const singleChatRoom = catchAsync(async (req, res) => {
  const authId = (req?.user as { userId: string })?.userId;
  const { chatRoomId } = req.params;
  const result = await ChatRoomService.getSingleChatRoom(chatRoomId, authId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    message: 'Single chat room retrieved successfully!',
    success: true,
    data: result,
  });
});

const chatRoomMedia = catchAsync(async (req, res) => {
  const authId = (req?.user as { userId: string })?.userId;
  const { chatRoomId } = req.params;
  const result = await ChatRoomService.getChatRoomMedia(chatRoomId, authId);

  return sendResponse(res, {
    statusCode: httpStatus.OK,
    message: 'Chat room media retrieved successfully!',
    success: true,
    data: result,
  });
});

export const ChatRoomController = {
  createChatRoom,
  chatRoomList,
  singleChatRoom,
  chatRoomMedia,
};
