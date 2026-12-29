require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 4000;
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:3000';
const MAX_ROOM_SIZE = parseInt(process.env.MAX_ROOM_SIZE || '4', 10);

app.use(cors({ origin: CLIENT_URL }));
app.use(express.json());

// Basic health check endpoint (useful for Render/Railway uptime checks)
app.get('/health', (req, res) => {
  res.json({ status: 'ok', activeRooms: rooms.size });
});

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: CLIENT_URL,
    methods: ['GET', 'POST'],
  },
  maxHttpBufferSize: 5e6,
});

/**
 * In-memory room store.
 * Structure:
 * Map<roomId, {
 *   hostId: string,
 *   users: Array<{ socketId: string, name: string, peerId?: string, isHost: boolean }>,
 *   mode: 'youtube' | 'screen',
 *   videoId: string | null
 * }>
 */
const rooms = new Map();

io.on('connection', (socket) => {
  console.log(`[Socket Connected] ${socket.id}`);

  // 1. Join a Room
  socket.on('join_room', ({ roomId, userName, peerId }, callback) => {
    if (!roomId || !userName) {
      return callback?.({ error: 'Room ID and display name are required.' });
    }

    // Initialize room if it doesn't exist yet
    if (!rooms.has(roomId)) {
      rooms.set(roomId, {
        hostId: socket.id,
        users: [],
        mode: 'youtube',
        videoId: null,
      });
    }

    const room = rooms.get(roomId);

    // Enforce room capacity cap
    if (room.users.length >= MAX_ROOM_SIZE) {
      return callback?.({
        error: `Room is full (max ${MAX_ROOM_SIZE} people to protect stream quality).`,
      });
    }

    const isHost = room.hostId === socket.id || room.users.length === 0;
    if (isHost) room.hostId = socket.id;

    const newUser = {
      socketId: socket.id,
      name: userName.trim(),
      peerId: peerId || null,
      isHost,
    };

    room.users.push(newUser);
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.userName = newUser.name;

    console.log(`[Join] ${newUser.name} (${socket.id}) joined room ${roomId} (Host: ${isHost})`);

    // Send current room state back to the joining user
    callback?.({
      success: true,
      room: {
        roomId,
        hostId: room.hostId,
        users: room.users,
        mode: room.mode,
        videoId: room.videoId,
      },
    });

    // Notify everyone else in the room
    socket.to(roomId).emit('user_joined', {
      user: newUser,
      users: room.users,
    });
  });

  // 2. Clean Leave / Disconnect Handler
  const handleLeave = () => {
    const roomId = socket.data.roomId;
    if (!roomId || !rooms.has(roomId)) return;

    const room = rooms.get(roomId);
    const departingUser = room.users.find((u) => u.socketId === socket.id);
    if (!departingUser) return;

    room.users = room.users.filter((u) => u.socketId !== socket.id);
    socket.leave(roomId);
    socket.data.roomId = null;

    // Delete room from memory if empty
    if (room.users.length === 0) {
      rooms.delete(roomId);
      console.log(`[Room Closed] ${roomId} is empty and removed from memory.`);
      return;
    }

    // Reassign host if the departing user was the host
    let newHostId = room.hostId;
    if (departingUser.isHost) {
      room.users[0].isHost = true;
      room.hostId = room.users[0].socketId;
      newHostId = room.hostId;
      console.log(`[Host Promoted] ${room.users[0].name} is now host of ${roomId}`);
    }

    io.to(roomId).emit('user_left', {
      socketId: socket.id,
      userName: departingUser.name,
      newHostId,
      users: room.users,
    });
  };

  socket.on('leave_room', handleLeave);
  socket.on('disconnect', () => {
    console.log(`[Socket Disconnected] ${socket.id}`);
    handleLeave();
  });

  // 2. Chat Message
  socket.on('send_message', ({ roomId, text }) => {
    if (!roomId || !text || !text.trim()) return;
    const message = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      senderId: socket.id,
      senderName: socket.data.userName || 'Guest',
      text: text.trim().slice(0, 500),
      timestamp: Date.now(),
    };
    io.to(roomId).emit('receive_message', message);
  });

  // 2b. Voice Note Message
  socket.on('send_voice_note', ({ roomId, audioData, mimeType, duration }) => {
    if (!roomId || !audioData) return;
    // Basic guard: reject anything suspiciously huge (> 4MB base64 string)
    if (typeof audioData !== 'string' || audioData.length > 4_000_000) return;

    const message = {
      id: `vn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      senderId: socket.id,
      senderName: socket.data.userName || 'Guest',
      text: '',
      audioData,
      mimeType: mimeType || 'audio/webm',
      duration: Math.min(Math.max(Number(duration) || 0, 1), 60),
      timestamp: Date.now(),
    };
    io.to(roomId).emit('receive_message', message);
  });

  // 3. Typing Indicator
  socket.on('typing', ({ roomId, isTyping }) => {
    if (!roomId) return;
    socket.to(roomId).emit('user_typing', {
      socketId: socket.id,
      userName: socket.data.userName,
      isTyping,
    });
  });

  // 4. Floating Emoji Reaction
  socket.on('send_reaction', ({ roomId, emoji }) => {
    if (!roomId || !emoji) return;
    io.to(roomId).emit('receive_reaction', {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      emoji,
      senderName: socket.data.userName || 'Guest',
    });
  });

  // 5. YouTube: Load / Change Video
  socket.on('change_video', ({ roomId, videoId }) => {
    const room = rooms.get(roomId);
    if (!room || !videoId) return;
    room.mode = 'youtube';
    room.videoId = videoId;
    io.to(roomId).emit('video_changed', {
      videoId,
      changedBy: socket.data.userName || 'Host',
    });
  });

  // 6. YouTube: Play / Pause / Seek
  socket.on('video_play', ({ roomId, time }) => {
    socket.to(roomId).emit('sync_play', { time });
  });

  socket.on('video_pause', ({ roomId, time }) => {
    socket.to(roomId).emit('sync_pause', { time });
  });

  socket.on('video_seek', ({ roomId, time }) => {
    socket.to(roomId).emit('sync_seek', { time });
  });

  // 7. YouTube: Buffering Awareness (Poor Mobile Internet)
  socket.on('viewer_buffering', ({ roomId }) => {
    socket.to(roomId).emit('user_buffering', {
      socketId: socket.id,
      userName: socket.data.userName || 'A viewer',
    });
  });

  socket.on('viewer_ready', ({ roomId }) => {
    socket.to(roomId).emit('user_ready', {
      socketId: socket.id,
    });
  });

  // 8. Manual "Sync with Host" Request
  socket.on('request_sync', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room || !room.hostId) return;
    io.to(room.hostId).emit('host_sync_request', { requesterId: socket.id });
  });

  socket.on('host_sync_response', ({ requesterId, time, isPlaying }) => {
    io.to(requesterId).emit('force_sync', { time, isPlaying });
  });


  // 9. Switch Room Mode ('youtube' | 'screen')
  socket.on('switch_mode', ({ roomId, mode }) => {
    const room = rooms.get(roomId);
    if (!room || (mode !== 'youtube' && mode !== 'screen')) return;
    room.mode = mode;
    io.to(roomId).emit('mode_changed', { mode });
  });

  // 10. Save / Broadcast PeerJS ID for WebRTC Screen Sharing
  socket.on('register_peer', ({ roomId, peerId }) => {
    const room = rooms.get(roomId);
    if (!room || !peerId) return;
    const user = room.users.find((u) => u.socketId === socket.id);
    if (user) {
      user.peerId = peerId;
      socket.to(roomId).emit('peer_registered', {
        socketId: socket.id,
        peerId,
        userName: user.name,
        isHost: user.isHost,
      });
    }
  });

  // 11. Notify viewers when Host starts/stops VLC screen share
  socket.on('screen_share_started', ({ roomId, hostPeerId, quality }) => {
    socket.to(roomId).emit('host_started_screen', { hostPeerId, quality });
  });
  //12.Allow late/newly switched viewres to pull an active screen share
  socket.on('request_screen_share', ({ roomId, viewerPeerId }) => {
    const room = rooms.get(roomId);
    if (!room || !room.hostId || !viewerPeerId) return;
    io.to(room.hostId).emit('viewer_needs_screen', {viewerPeerId}); 
  });

  socket.on('screen_share_stopped', ({ roomId }) => {
    socket.to(roomId).emit('host_stopped_screen');
  });
  
  // 13. Camera Bubbles: Track separate PeerJS ID for optional cameras
  socket.on('camera_state_changed', ({ roomId, cameraPeerId, enabled, micEnabled }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    const user = room.users.find((u) => u.socketId === socket.id);
    if (!user) return;

    user.cameraPeerId = enabled ? cameraPeerId : null;
    user.cameraEnabled = Boolean(enabled);
    user.micEnabled = Boolean(micEnabled);

    socket.to(roomId).emit('user_camera_updated', {
      socketId: socket.id,
      userName: user.name,
      cameraPeerId: user.cameraPeerId,
      cameraEnabled: user.cameraEnabled,
      micEnabled: user.micEnabled,
    });
  });

  // 13b. Register camera PeerJS ID even when camera is OFF (allows receive-only viewing)
  socket.on('register_camera_peer', ({ roomId, cameraPeerId }) => {
    const room = rooms.get(roomId);
    if (!room || !cameraPeerId) return;
    const user = room.users.find((u) => u.socketId === socket.id);
    if (!user) return;
    user.cameraPeerId = cameraPeerId;
    socket.to(roomId).emit('camera_peer_registered', {
      socketId: socket.id,
      cameraPeerId,
      userName: user.name,
    });
  });
});

server.listen(PORT, () => {
  console.log(`Watch Party signaling server running on http://localhost:${PORT}`);
});