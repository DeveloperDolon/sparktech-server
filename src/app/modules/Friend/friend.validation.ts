import { z } from 'zod';

const sendRequestValidation = z.object({
  body: z.object({
    receiverId: z.string().min(1, 'Recipient user ID is required'),
  }),
});

export const FriendValidation = {
  sendRequestValidation,
};
