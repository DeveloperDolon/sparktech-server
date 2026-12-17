import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import httpStatus from 'http-status';
import config from '../../config';
import AppError from '../../errors/AppError';
import { Attachment } from './attachment.model';
import {
  TAttachmentCategory,
  TAttachmentPurpose,
} from './attachment.interface';
import { ChatRoom } from '../ChatRoom/chatroom.model';

const IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.txt',
  '.csv',
  '.md',
  '.json',
  '.zip',
  '.mp3',
  '.wav',
  '.ogg',
  '.webm',
  '.mp4',
  '.mov',
]);

const ALLOWED_MIME_TYPES = new Set([
  ...IMAGE_MIME_TYPES,
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  'application/zip',
  'application/x-zip-compressed',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'video/webm',
  'video/mp4',
  'video/quicktime',
]);

const ensureDir = (dirPath: string) => {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
};

export const getCategoryFromMime = (mimeType: string): TAttachmentCategory => {
  if (IMAGE_MIME_TYPES.has(mimeType)) return 'image';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType.startsWith('video/')) return 'video';
  if (
    mimeType.includes('pdf') ||
    mimeType.includes('word') ||
    mimeType.includes('excel') ||
    mimeType.includes('spreadsheet') ||
    mimeType.includes('presentation') ||
    mimeType.includes('powerpoint') ||
    mimeType.startsWith('text/') ||
    mimeType === 'application/json'
  ) {
    return 'document';
  }
  return 'other';
};

const verifyMagicBytes = (filePath: string, mimeType: string): boolean => {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buffer, 0, 12, 0);
    if (bytesRead < 4) return false;

    if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    }
    if (mimeType === 'image/gif') {
      const header = buffer.slice(0, 6).toString('ascii');
      return header === 'GIF87a' || header === 'GIF89a';
    }
    if (mimeType === 'image/webp') {
      return (
        buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
        buffer.slice(8, 12).toString('ascii') === 'WEBP'
      );
    }
    if (mimeType === 'application/pdf') {
      return buffer.slice(0, 4).toString('ascii') === '%PDF';
    }
    return true;
  } finally {
    fs.closeSync(fd);
  }
};

export const createMulterUploader = (options: {
  purpose: TAttachmentPurpose;
  maxSizeBytes?: number;
  imagesOnly?: boolean;
}) => {
  const subDir = options.purpose === 'avatar' ? 'avatars' : 'attachments';
  const targetDir = path.join(config.upload_dir, subDir);
  ensureDir(targetDir);

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDir(targetDir);
      cb(null, targetDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${uuidv4()}${ext}`);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: options.maxSizeBytes || config.max_file_size_bytes,
      files: options.purpose === 'avatar' ? 1 : 10,
    },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const mime = file.mimetype.toLowerCase();

      if (options.imagesOnly) {
        if (!IMAGE_MIME_TYPES.has(mime)) {
          return cb(
            new AppError(
              httpStatus.BAD_REQUEST,
              'Only JPG, JPEG, PNG, WebP, and GIF images are allowed',
            ),
          );
        }
        return cb(null, true);
      }

      if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(mime)) {
        return cb(
          new AppError(
            httpStatus.BAD_REQUEST,
            `File type "${ext || mime}" is not supported`,
          ),
        );
      }
      return cb(null, true);
    },
  });
};

const cleanupFiles = (files: Express.Multer.File[]) => {
  for (const file of files) {
    if (file.path && fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }
  }
};

const saveUploadedAttachments = async (params: {
  files: Express.Multer.File[];
  uploaderId: string;
  chatRoomId?: string;
  purpose: TAttachmentPurpose;
}) => {
  const { files, uploaderId, chatRoomId, purpose } = params;

  if (!files || files.length === 0) {
    throw new AppError(httpStatus.BAD_REQUEST, 'No files were uploaded');
  }

  if (purpose === 'message' && chatRoomId) {
    const room = await ChatRoom.findOne({ id: chatRoomId });
    if (!room) {
      cleanupFiles(files);
      throw new AppError(httpStatus.NOT_FOUND, 'Conversation not found');
    }
    if (!room.users.includes(uploaderId)) {
      cleanupFiles(files);
      throw new AppError(
        httpStatus.FORBIDDEN,
        'You are not authorized to upload files to this conversation',
      );
    }
  }

  const created = [];
  for (const file of files) {
    const mime = file.mimetype.toLowerCase();
    if (!verifyMagicBytes(file.path, mime)) {
      cleanupFiles(files);
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `File "${file.originalname}" failed content validation`,
      );
    }

    const attachment = await Attachment.create({
      uploaderId,
      chatRoomId: chatRoomId || null,
      purpose,
      originalName: path.basename(file.originalname),
      storedName: file.filename,
      mimeType: mime,
      size: file.size,
      storagePath: file.path,
      category: getCategoryFromMime(mime),
    });
    created.push(attachment);
  }

  return created;
};

const getAuthorizedAttachment = async (
  attachmentId: string,
  requesterId: string,
) => {
  const attachment = await Attachment.findOne({ id: attachmentId });
  if (!attachment) {
    throw new AppError(httpStatus.NOT_FOUND, 'File not found');
  }

  if (attachment.purpose === 'message') {
    if (attachment.chatRoomId) {
      const room = await ChatRoom.findOne({ id: attachment.chatRoomId });
      if (!room || !room.users.includes(requesterId)) {
        throw new AppError(
          httpStatus.FORBIDDEN,
          'You are not authorized to access this file',
        );
      }
    } else if (attachment.uploaderId !== requesterId) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        'You are not authorized to access this file',
      );
    }
  }

  if (!fs.existsSync(attachment.storagePath)) {
    throw new AppError(httpStatus.NOT_FOUND, 'File no longer exists on disk');
  }

  return attachment;
};

export const AttachmentService = {
  saveUploadedAttachments,
  getAuthorizedAttachment,
};
