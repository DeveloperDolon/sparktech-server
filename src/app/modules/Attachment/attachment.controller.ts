import fs from 'fs';
import path from 'path';
import httpStatus from 'http-status';
import catchAsync from '../../utiils/catchAsync';
import sendResponse from '../../utiils/sendResponse';
import AppError from '../../errors/AppError';
import config from '../../config';
import { AttachmentService } from './attachment.service';

const uploadFiles = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const chatRoomId = req.body?.chatRoomId as string | undefined;
  const files = (req.files as Express.Multer.File[]) || [];

  const attachments = await AttachmentService.saveUploadedAttachments({
    files,
    uploaderId: authId,
    chatRoomId,
    purpose: 'message',
  });

  const formatted = attachments.map((att) => ({
    id: att.id,
    originalName: att.originalName,
    mimeType: att.mimeType,
    size: att.size,
    category: att.category,
    url: `/files/${att.id}`,
    createdAt: att.createdAt,
  }));

  return sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: 'Files uploaded successfully',
    data: formatted,
  });
});

const getFile = catchAsync(async (req, res) => {
  const authId = (req.user as { userId: string }).userId;
  const { attachmentId } = req.params;
  const download = req.query.download === 'true';

  const attachment = await AttachmentService.getAuthorizedAttachment(
    attachmentId,
    authId,
  );

  const safeName = attachment.originalName.replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', attachment.mimeType);
  res.setHeader(
    'Content-Disposition',
    `${download ? 'attachment' : 'inline'}; filename="${safeName}"`,
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');

  return res.sendFile(path.resolve(attachment.storagePath));
});

const getAvatarFile = catchAsync(async (req, res) => {
  const filename = path.basename(req.params.filename);
  const avatarPath = path.resolve(
    path.join(config.upload_dir, 'avatars', filename),
  );

  if (!fs.existsSync(avatarPath)) {
    throw new AppError(httpStatus.NOT_FOUND, 'Avatar not found');
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(avatarPath);
});

export const AttachmentController = {
  uploadFiles,
  getFile,
  getAvatarFile,
};
