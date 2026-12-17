import express from 'express';
import auth from '../../middleware/auth';
import { createMulterUploader } from './attachment.service';
import { AttachmentController } from './attachment.controller';

const router = express.Router();

const attachmentUpload = createMulterUploader({ purpose: 'message' });

router.post(
  '/upload',
  auth(),
  attachmentUpload.array('files', 10),
  AttachmentController.uploadFiles,
);

router.get('/avatars/:filename', AttachmentController.getAvatarFile);

router.get('/:attachmentId', auth(), AttachmentController.getFile);

export const AttachmentRoutes = router;
