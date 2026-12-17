import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';
import { io as ioClient, Socket } from 'socket.io-client';
import config from '../app/config';
import app from '../app';
import { httpServer } from '../app/lib/socket';
import { User } from '../app/modules/User/user.model';
import { Friendship, FriendRequest } from '../app/modules/Friend/friend.model';
import { ChatRoom } from '../app/modules/ChatRoom/chatroom.model';
import { Message } from '../app/modules/Message/message.model';
import { Attachment } from '../app/modules/Attachment/attachment.model';
import { Call } from '../app/modules/Call/call.model';
import { Notification } from '../app/modules/Notification/notification.model';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const connectSocket = (port: number, token: string): Promise<Socket> =>
  new Promise((resolve, reject) => {
    const socket = ioClient(`http://127.0.0.1:${port}`, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (err) => reject(err));
  });

async function runTests() {
  const runId = Date.now().toString();
  const aliceEmail = `alice.e2e.${runId}@example.com`;
  const bobEmail = `bob.e2e.${runId}@example.com`;
  const charlieEmail = `charlie.e2e.${runId}@example.com`;

  let port = 0;
  let aliceSocket: Socket | null = null;
  let bobSocket: Socket | null = null;

  try {
    await mongoose.connect(config.database_url as string);
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });

    console.log(`Test server started on port ${port}`);

    // 1. Register & login three users (Alice, Bob, Charlie)
    const regAlice = await request(app)
      .post('/user/register')
      .send({
        password: 'Password123!',
        user: {
          name: 'Alice Tester',
          email: aliceEmail,
          username: `alice_${runId}`,
        },
      })
      .expect(201);
    const aliceId = regAlice.body.data.id;
    assert.ok(aliceId);

    const regBob = await request(app)
      .post('/user/register')
      .send({
        password: 'Password123!',
        user: {
          name: 'Bob Tester',
          email: bobEmail,
          username: `bob_${runId}`,
        },
      })
      .expect(201);
    const bobId = regBob.body.data.id;

    const regCharlie = await request(app)
      .post('/user/register')
      .send({
        password: 'Password123!',
        user: {
          name: 'Charlie Outsider',
          email: charlieEmail,
          username: `charlie_${runId}`,
        },
      })
      .expect(201);
    const charlieId = regCharlie.body.data.id;

    const loginAlice = await request(app)
      .post('/user/login')
      .send({ email: aliceEmail, password: 'Password123!' })
      .expect(200);
    const aliceToken = loginAlice.body.data.accessToken;

    const loginBob = await request(app)
      .post('/user/login')
      .send({ email: bobEmail, password: 'Password123!' })
      .expect(200);
    const bobToken = loginBob.body.data.accessToken;

    const loginCharlie = await request(app)
      .post('/user/login')
      .send({ email: charlieEmail, password: 'Password123!' })
      .expect(200);
    const charlieToken = loginCharlie.body.data.accessToken;

    console.log('✓ 1. Registration & login passed');

    // 2. Unauthorized access checks
    await request(app).get('/user/me').expect(401);
    await new Promise<void>((resolve, reject) => {
      const badSocket = ioClient(`http://127.0.0.1:${port}`, {
        transports: ['websocket'],
        reconnection: false,
      });
      badSocket.on('connect', () => {
        badSocket.disconnect();
        reject(new Error('Unauthenticated socket should not connect'));
      });
      badSocket.on('connect_error', () => {
        badSocket.disconnect();
        resolve();
      });
    });
    console.log('✓ 2. Unauthorized HTTP & Socket access blocked');

    // 3. Profile update & avatar upload
    const profileRes = await request(app)
      .patch('/user/profile')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        bio: 'E2E test bio',
        customStatus: 'Available for testing',
        availability: 'online',
      })
      .expect(200);
    assert.equal(profileRes.body.data.bio, 'E2E test bio');

    // Minimal 1x1 PNG buffer
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const tmpPng = path.join('/tmp', `avatar-${runId}.png`);
    fs.writeFileSync(tmpPng, Buffer.from(pngBase64, 'base64'));
    const avatarRes = await request(app)
      .post('/user/avatar')
      .set('Authorization', `Bearer ${aliceToken}`)
      .attach('avatar', tmpPng)
      .expect(200);
    assert.ok(avatarRes.body.data.avatar.startsWith('/files/avatars/'));
    console.log('✓ 3. Profile update & avatar upload passed');

    // 4. Search & Friend Request workflow (self, duplicate, cancel, reject, accept)
    const searchRes = await request(app)
      .get(`/user/search?q=bob_${runId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    assert.equal(searchRes.body.data.length, 1);
    assert.equal(searchRes.body.data[0].id, bobId);

    // Self request rejected
    await request(app)
      .post('/friends/request')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ receiverId: aliceId })
      .expect(400);

    // Send & Cancel
    const reqCancel = await request(app)
      .post('/friends/request')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ receiverId: bobId })
      .expect(201);
    const cancelId = reqCancel.body.data.id;

    // Duplicate blocked
    await request(app)
      .post('/friends/request')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ receiverId: bobId })
      .expect(409);

    await request(app)
      .delete(`/friends/request/${cancelId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);

    // Send & Reject (Charlie -> Alice)
    const reqReject = await request(app)
      .post('/friends/request')
      .set('Authorization', `Bearer ${charlieToken}`)
      .send({ receiverId: aliceId })
      .expect(201);
    await request(app)
      .post(`/friends/request/${reqReject.body.data.id}/reject`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);

    // Send & Accept (Alice -> Bob)
    const reqAccept = await request(app)
      .post('/friends/request')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ receiverId: bobId })
      .expect(201);
    await request(app)
      .post(`/friends/request/${reqAccept.body.data.id}/accept`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);

    const friendsList = await request(app)
      .get('/friends')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    assert.equal(friendsList.body.data.length, 1);
    assert.equal(friendsList.body.data[0].id, bobId);
    console.log('✓ 4. Search & friend request lifecycle passed');

    // 5. Connect sockets & verify offline message delivery on reconnect
    aliceSocket = await connectSocket(port, aliceToken);

    const roomRes = await request(app)
      .post('/chatroom/create')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ userId: bobId })
      .expect(200);
    const chatRoomId = roomRes.body.data.id;
    assert.ok(chatRoomId);

    // Send message while Bob is offline -> status should be 'sent'
    const offlineMsgRes = await request(app)
      .post(`/messages/${chatRoomId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ content: 'Hello while offline', receiverId: bobId })
      .expect(201);
    assert.equal(offlineMsgRes.body.data.status, 'sent');

    // Listen on Alice socket for delivery receipt when Bob connects
    const deliveredPromise = new Promise<{ messageIds: string[] }>((resolve) => {
      aliceSocket!.once('message:delivered', (d) => resolve(d));
    });

    bobSocket = await connectSocket(port, bobToken);
    const deliveredData = await deliveredPromise;
    assert.ok(deliveredData.messageIds.includes(offlineMsgRes.body.data.id));
    console.log('✓ 5. Offline message delivered automatically on reconnect');

    // 6. Real-time messaging, typing indicator, edit, react, pin, delete, search, read receipt
    const typingPromise = new Promise<{ userId: string }>((resolve) => {
      bobSocket!.once('typing:start', (d) => resolve(d));
    });
    aliceSocket.emit('typing:start', { chatRoomId, receiverId: bobId });
    const typingData = await typingPromise;
    assert.equal(typingData.userId, aliceId);

    const msgPromise = new Promise<{ id: string; content: string }>((resolve) => {
      bobSocket!.once('message', (d) => resolve(d));
    });
    aliceSocket.emit('message', {
      chatRoomId,
      receiverId: bobId,
      content: 'Real-time hello Bob!',
    });
    const rtMsg = await msgPromise;
    assert.equal(rtMsg.content, 'Real-time hello Bob!');

    // Reply, Edit, React, Pin, Search
    const replyRes = await request(app)
      .post(`/messages/${chatRoomId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        content: 'Replying to you Alice',
        receiverId: aliceId,
        replyTo: rtMsg.id,
      })
      .expect(201);
    assert.equal(replyRes.body.data.replyToMessage.id, rtMsg.id);

    const editRes = await request(app)
      .patch(`/messages/${rtMsg.id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ content: 'Real-time hello Bob (edited)!' })
      .expect(200);
    assert.equal(editRes.body.data.isEdited, true);

    const reactRes = await request(app)
      .post(`/messages/${rtMsg.id}/reaction`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ emoji: '👍' })
      .expect(200);
    assert.equal(reactRes.body.data.reactions.length, 1);

    const pinRes = await request(app)
      .post(`/messages/${rtMsg.id}/pin`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    assert.equal(pinRes.body.data.isPinned, true);

    const searchMsgRes = await request(app)
      .get(`/messages/${chatRoomId}/search?q=edited`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    assert.equal(searchMsgRes.body.data.length, 1);

    // Read receipt
    const seenPromise = new Promise<{ seenBy: string }>((resolve) => {
      aliceSocket!.once('message:seen', (d) => resolve(d));
    });
    await request(app)
      .post(`/messages/${chatRoomId}/read`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    const seenData = await seenPromise;
    assert.equal(seenData.seenBy, bobId);

    // Unauthorized access by Charlie blocked
    await request(app)
      .get(`/messages/${chatRoomId}`)
      .set('Authorization', `Bearer ${charlieToken}`)
      .expect(403);
    await request(app)
      .get(`/chatroom/${chatRoomId}`)
      .set('Authorization', `Bearer ${charlieToken}`)
      .expect(403);
    console.log('✓ 6. Real-time messaging, edit, reply, react, pin, search & auth passed');

    // 7. File upload & authorization check
    const uploadRes = await request(app)
      .post('/files/upload')
      .set('Authorization', `Bearer ${aliceToken}`)
      .field('chatRoomId', chatRoomId)
      .attach('files', tmpPng)
      .expect(201);
    const attachmentId = uploadRes.body.data[0].id;

    // Bob can access, Charlie gets 403
    await request(app)
      .get(`/files/${attachmentId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    await request(app)
      .get(`/files/${attachmentId}`)
      .set('Authorization', `Bearer ${charlieToken}`)
      .expect(403);

    // Send message with attachment & check /chatroom/:id/media
    await request(app)
      .post(`/messages/${chatRoomId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        content: 'Check this image https://example.com',
        attachmentIds: [attachmentId],
      })
      .expect(201);

    const mediaRes = await request(app)
      .get(`/chatroom/${chatRoomId}/media`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    assert.equal(mediaRes.body.data.images.length, 1);
    assert.equal(mediaRes.body.data.links.length, 1);
    console.log('✓ 7. Secure file upload, download authorization & media extraction passed');

    // 8. WebRTC Call signaling (initiate -> incoming -> accept -> offer/answer/ice -> end) & Call History
    const incomingPromise = new Promise<{ call: { id: string } }>((resolve) => {
      bobSocket!.once('call:incoming', (d) => resolve(d));
    });
    const acceptedPromise = new Promise<{ call: { id: string } }>((resolve) => {
      aliceSocket!.once('call:accepted', (d) => resolve(d));
    });
    const offerPromise = new Promise<{ sdp: unknown }>((resolve) => {
      bobSocket!.once('call:offer', (d) => resolve(d));
    });

    const initAck = await new Promise<{
      success: boolean;
      data?: { call: { id: string } };
    }>((resolve) => {
      aliceSocket!.emit(
        'call:initiate',
        { calleeId: bobId, chatRoomId, callType: 'video' },
        (res: { success: boolean; data?: { call: { id: string } } }) =>
          resolve(res),
      );
    });
    assert.equal(initAck.success, true);
    const callId = initAck.data!.call.id;

    const incomingCall = await incomingPromise;
    assert.equal(incomingCall.call.id, callId);

    bobSocket.emit('call:accept', { callId });
    await acceptedPromise;

    aliceSocket.emit('call:offer', {
      callId,
      targetUserId: bobId,
      sdp: { type: 'offer', sdp: 'v=0...' },
    });
    const relayedOffer = await offerPromise;
    assert.ok(relayedOffer.sdp);

    await wait(1100);
    await new Promise<void>((resolve) => {
      aliceSocket!.emit('call:end', { callId, reason: 'hangup' }, () =>
        resolve(),
      );
    });

    const historyRes = await request(app)
      .get('/calls/history')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    assert.ok(historyRes.body.data.length >= 1);
    assert.equal(historyRes.body.data[0].status, 'completed');
    assert.equal(historyRes.body.data[0].callType, 'video');
    console.log('✓ 8. WebRTC call signaling & call history passed');

    // 9. Notifications check & mark all read
    const notifRes = await request(app)
      .get('/notifications')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    assert.ok(notifRes.body.data.notifications.length >= 1);

    await request(app)
      .patch('/notifications/read-all')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);

    const unreadRes = await request(app)
      .get('/notifications/unread-count')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    assert.equal(unreadRes.body.data.unreadCount, 0);
    console.log('✓ 9. Notifications persistence & mark-read passed');

    // 10. ICE servers endpoint
    const iceRes = await request(app)
      .get('/calls/ice-servers')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    assert.ok(Array.isArray(iceRes.body.data.iceServers));
    assert.ok(iceRes.body.data.iceServers.length >= 1);
    console.log('✓ 10. STUN/TURN ICE server configuration passed');

    // 11. Rejected & Missed calls
    const rejectIncomingPromise = new Promise<{ call: { id: string } }>(
      (resolve) => {
        bobSocket!.once('call:incoming', (d) => resolve(d));
      },
    );
    const rejectedEventPromise = new Promise<{ call: { status: string } }>(
      (resolve) => {
        aliceSocket!.once('call:rejected', (d) => resolve(d));
      },
    );
    const rejectInit = await new Promise<{
      success: boolean;
      data?: { call: { id: string } };
    }>((resolve) => {
      aliceSocket!.emit(
        'call:initiate',
        { calleeId: bobId, chatRoomId, callType: 'audio' },
        (res: { success: boolean; data?: { call: { id: string } } }) =>
          resolve(res),
      );
    });
    const rejIncoming = await rejectIncomingPromise;
    bobSocket.emit('call:reject', { callId: rejIncoming.call.id });
    const rejectedEvt = await rejectedEventPromise;
    assert.equal(rejectedEvt.call.status, 'rejected');

    // Missed call when Charlie is offline
    const missedInit = await new Promise<{
      success: boolean;
      data?: { call: { id: string; status: string }; calleeOffline?: boolean };
    }>((resolve) => {
      aliceSocket!.emit(
        'call:initiate',
        { calleeId: charlieId, callType: 'audio' },
        (res: {
          success: boolean;
          data?: { call: { id: string; status: string }; calleeOffline?: boolean };
        }) => resolve(res),
      );
    });
    assert.equal(missedInit.success, true);
    assert.equal(missedInit.data?.calleeOffline, true);
    assert.equal(missedInit.data?.call.status, 'missed');
    console.log('✓ 11. Rejected & missed call flows passed');

    // 12. Message pagination & deletion (mode=me & mode=everyone)
    const paginated = await request(app)
      .get(`/messages/${chatRoomId}?page=1&limit=2`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    assert.equal(paginated.body.data.messages.length, 2);
    assert.equal(paginated.body.data.hasMore, true);

    await request(app)
      .delete(`/messages/${rtMsg.id}?mode=everyone`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    const deletedDoc = await Message.findOne({ id: rtMsg.id });
    assert.equal(deletedDoc?.isDeleted, true);
    console.log('✓ 12. Message pagination & deletion passed');

    // 13. Password reset OTP flow & Logout
    const forgotRes = await request(app)
      .post('/user/forgot-password')
      .send({ email: charlieEmail })
      .expect(200);
    const devOtp = forgotRes.body.data.devOtp;
    assert.ok(devOtp);

    const verifyRes = await request(app)
      .post('/user/verify-otp')
      .send({ email: charlieEmail, otp: devOtp })
      .expect(200);
    const resetToken = verifyRes.body.data.resetToken;

    await request(app)
      .post('/user/reset-password')
      .send({
        email: charlieEmail,
        resetToken,
        newPassword: 'NewPassword456!',
      })
      .expect(200);

    await request(app)
      .post('/user/login')
      .send({ email: charlieEmail, password: 'NewPassword456!' })
      .expect(200);

    // Unfriend & Logout
    await request(app)
      .delete(`/friends/${bobId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    await request(app)
      .post('/user/logout')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    console.log('✓ 13. Password reset OTP, unfriend & logout passed');

    // Disconnect sockets cleanly before DB cleanup
    aliceSocket.disconnect();
    bobSocket.disconnect();
    aliceSocket = null;
    bobSocket = null;
    await wait(300);

    // Cleanup test data
    if (fs.existsSync(tmpPng)) fs.unlinkSync(tmpPng);
    const createdAttachments = await Attachment.find({
      uploaderId: { $in: [aliceId, bobId, charlieId] },
    });
    for (const att of createdAttachments) {
      if (att.storagePath && fs.existsSync(att.storagePath)) {
        fs.unlinkSync(att.storagePath);
      }
    }
    const createdRooms = await ChatRoom.find({
      users: { $in: [aliceId, bobId, charlieId] },
    }).select('id');
    const roomIds = createdRooms.map((r) => r.id);

    await Promise.all([
      User.deleteMany({ id: { $in: [aliceId, bobId, charlieId] } }),
      FriendRequest.deleteMany({
        $or: [
          { senderId: { $in: [aliceId, bobId, charlieId] } },
          { receiverId: { $in: [aliceId, bobId, charlieId] } },
        ],
      }),
      Friendship.deleteMany({ users: { $in: [aliceId, bobId, charlieId] } }),
      ChatRoom.deleteMany({ id: { $in: roomIds } }),
      Message.deleteMany({ chatRoom: { $in: roomIds } }),
      Attachment.deleteMany({
        uploaderId: { $in: [aliceId, bobId, charlieId] },
      }),
      Call.deleteMany({
        id: {
          $in: [
            callId,
            rejectInit.data!.call.id,
            missedInit.data!.call.id,
          ],
        },
      }),
      Notification.deleteMany({
        recipientId: { $in: [aliceId, bobId, charlieId] },
      }),
    ]);

    console.log('\nALL E2E BACKEND TESTS PASSED!');
  } finally {
    aliceSocket?.disconnect();
    bobSocket?.disconnect();
    await wait(200);
    httpServer.close();
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error('E2E TEST FAILED:', err);
  process.exit(1);
});
