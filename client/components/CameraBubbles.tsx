'use client';

import { useEffect, useRef, useState } from 'react';
import Peer, { MediaConnection } from 'peerjs';
import { Video, VideoOff, Mic, MicOff, Eye, EyeOff } from 'lucide-react';
import { getSocket } from '@/lib/socket';

interface User {
  socketId: string;
  name: string;
  isHost: boolean;
  cameraPeerId?: string | null;
  cameraEnabled?: boolean;
  micEnabled?: boolean;
}

interface RemoteCam {
  socketId: string;
  name: string;
  stream: MediaStream;
  micEnabled: boolean;
}

interface CameraBubblesProps {
  roomId: string;
  users: User[];
  mySocketId: string;
  isMobileLandscape?: boolean;
}

export default function CameraBubbles({
  roomId,
  users,
  mySocketId,
  isMobileLandscape = false,
}: CameraBubblesProps) {
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [remoteCams, setRemoteCams] = useState<RemoteCam[]>([]);

  const peerRef = useRef<Peer | null>(null);
  const myCamPeerIdRef = useRef<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const callsRef = useRef(new Map<string, MediaConnection>());
  const camPeersRef = useRef(new Map<string, { peerId: string; name: string }>());

  // Sync any existing cameraPeerIds from the users prop
  useEffect(() => {
    users.forEach((u) => {
      if (u.socketId !== mySocketId && u.cameraPeerId) {
        camPeersRef.current.set(u.socketId, { peerId: u.cameraPeerId, name: u.name });
      }
    });
  }, [users, mySocketId]);

  // Initialize a dedicated PeerJS instance just for camera bubbles
  useEffect(() => {
    const peer = new Peer({
      config: {
        iceServers: [
          { urls: 'stun:stun.relay.metered.ca:80' },
          {
            urls: 'turn:standard.relay.metered.ca:80',
            username: process.env.NEXT_PUBLIC_TURN_USERNAME || '',
            credential: process.env.NEXT_PUBLIC_TURN_PASSWORD || '',
          },
          {
            urls: 'turn:standard.relay.metered.ca:443?transport=tcp',
            username: process.env.NEXT_PUBLIC_TURN_USERNAME || '',
            credential: process.env.NEXT_PUBLIC_TURN_PASSWORD || '',
          },
        ],
      },
    });

    peer.on('open', (id) => {
      myCamPeerIdRef.current = id;
      getSocket().emit('register_camera_peer', { roomId, cameraPeerId: id });
    });

    // Answer incoming camera calls from other room members (even if our own camera is off)
    peer.on('call', (call) => {
      if (call.metadata?.type !== 'camera') return;
      const callerSocketId = call.metadata?.socketId as string;
      const callerName = (call.metadata?.userName as string) || 'Guest';

      call.answer(localStreamRef.current || undefined);

      call.on('stream', (stream) => {
        setRemoteCams((prev) => {
          const filtered = prev.filter((c) => c.socketId !== callerSocketId);
          return [
            ...filtered,
            {
              socketId: callerSocketId,
              name: callerName,
              stream,
              micEnabled: Boolean(call.metadata?.micEnabled),
            },
          ];
        });
      });

      call.on('close', () => {
        setRemoteCams((prev) => prev.filter((c) => c.socketId !== callerSocketId));
        callsRef.current.delete(callerSocketId);
      });

      callsRef.current.set(callerSocketId, call);
    });

    peerRef.current = peer;

    return () => {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      callsRef.current.forEach((c) => c.close());
      callsRef.current.clear();
      peer.destroy();
    };
  }, [roomId]);

  // Listen for peers registering their cameraPeerId or toggling camera/mic
  useEffect(() => {
    const socket = getSocket();

    const handlePeerRegistered = ({
      socketId,
      cameraPeerId,
      userName,
    }: {
      socketId: string;
      cameraPeerId: string;
      userName: string;
    }) => {
      if (socketId === mySocketId || !cameraPeerId) return;
      camPeersRef.current.set(socketId, { peerId: cameraPeerId, name: userName });

      // If our camera is already ON when a new user registers, call them immediately
      if (localStreamRef.current && peerRef.current && !callsRef.current.has(socketId)) {
        const myName = users.find((u) => u.socketId === mySocketId)?.name || 'Guest';
        const call = peerRef.current.call(cameraPeerId, localStreamRef.current, {
          metadata: {
            type: 'camera',
            socketId: mySocketId,
            userName: myName,
            micEnabled: micOn,
          },
        });
        call.on('stream', (remoteStream) => {
          setRemoteCams((prev) => {
            const filtered = prev.filter((c) => c.socketId !== socketId);
            return [
              ...filtered,
              { socketId, name: userName, stream: remoteStream, micEnabled: false },
            ];
          });
        });
        call.on('close', () => {
          setRemoteCams((prev) => prev.filter((c) => c.socketId !== socketId));
          callsRef.current.delete(socketId);
        });
        callsRef.current.set(socketId, call);
      }
    };

    const handleCameraUpdate = ({
      socketId,
      userName,
      cameraPeerId,
      cameraEnabled,
      micEnabled,
    }: {
      socketId: string;
      userName: string;
      cameraPeerId: string | null;
      cameraEnabled: boolean;
      micEnabled: boolean;
    }) => {
      if (cameraPeerId && socketId !== mySocketId) {
        camPeersRef.current.set(socketId, { peerId: cameraPeerId, name: userName });
      }

      if (!cameraEnabled || !cameraPeerId) {
        setRemoteCams((prev) => prev.filter((c) => c.socketId !== socketId));
        // Only close the call if we aren't actively sending our own camera to them
        if (!localStreamRef.current) {
          callsRef.current.get(socketId)?.close();
          callsRef.current.delete(socketId);
        }
        return;
      }

      setRemoteCams((prev) =>
        prev.map((c) => (c.socketId === socketId ? { ...c, micEnabled } : c))
      );

      if (localStreamRef.current && peerRef.current && !callsRef.current.has(socketId)) {
        const call = peerRef.current.call(cameraPeerId, localStreamRef.current, {
          metadata: {
            type: 'camera',
            socketId: mySocketId,
            userName: users.find((u) => u.socketId === mySocketId)?.name || 'Guest',
            micEnabled: micOn,
          },
        });
        call.on('stream', (stream) => {
          setRemoteCams((prev) => {
            const filtered = prev.filter((c) => c.socketId !== socketId);
            return [...filtered, { socketId, name: userName, stream, micEnabled }];
          });
        });
        call.on('close', () => {
          setRemoteCams((prev) => prev.filter((c) => c.socketId !== socketId));
          callsRef.current.delete(socketId);
        });
        callsRef.current.set(socketId, call);
      }
    };

    const handleUserLeft = ({ socketId }: { socketId: string }) => {
      camPeersRef.current.delete(socketId);
      callsRef.current.get(socketId)?.close();
      callsRef.current.delete(socketId);
      setRemoteCams((prev) => prev.filter((c) => c.socketId !== socketId));
    };

    socket.on('camera_peer_registered', handlePeerRegistered);
    socket.on('user_camera_updated', handleCameraUpdate);
    socket.on('user_left', handleUserLeft);
    return () => {
      socket.off('camera_peer_registered', handlePeerRegistered);
      socket.off('user_camera_updated', handleCameraUpdate);
      socket.off('user_left', handleUserLeft);
    };
  }, [mySocketId, users, micOn]);

  // Attach local stream to preview element
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
  }, [camOn, collapsed]);

  const toggleCamera = async () => {
    const socket = getSocket();

    if (camOn) {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setCamOn(false);
      setMicOn(false);
      socket.emit('camera_state_changed', {
        roomId,
        cameraPeerId: myCamPeerIdRef.current,
        enabled: false,
        micEnabled: false,
      });
      return;
    }

    try {
      // Low bitrate/resolution to protect mobile battery & TURN quota
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320, max: 480 },
          height: { ideal: 240, max: 360 },
          frameRate: { ideal: 15, max: 20 },
          facingMode: 'user',
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
      });

      // Mute mic by default to prevent movie audio echo
      stream.getAudioTracks().forEach((t) => (t.enabled = false));
      localStreamRef.current = stream;
      setCamOn(true);
      setMicOn(false);

      socket.emit('camera_state_changed', {
        roomId,
        cameraPeerId: myCamPeerIdRef.current,
        enabled: true,
        micEnabled: false,
      });

      // Call every other peer registered in camPeersRef (even if their camera is OFF)
      const myName = users.find((u) => u.socketId === mySocketId)?.name || 'Guest';
      camPeersRef.current.forEach(({ peerId, name }, targetSocketId) => {
        if (!peerRef.current) return;

        // Clean up any stale call before opening a fresh one so tracks always connect
        if (callsRef.current.has(targetSocketId)) {
          callsRef.current.get(targetSocketId)?.close();
          callsRef.current.delete(targetSocketId);
        }

        const call = peerRef.current.call(peerId, stream, {
          metadata: {
            type: 'camera',
            socketId: mySocketId,
            userName: myName,
            micEnabled: false,
          },
        });
        call.on('stream', (remoteStream) => {
          setRemoteCams((prev) => {
            const filtered = prev.filter((c) => c.socketId !== targetSocketId);
            return [
              ...filtered,
              { socketId: targetSocketId, name, stream: remoteStream, micEnabled: false },
            ];
          });
        });
        call.on('close', () => {
          setRemoteCams((prev) => prev.filter((c) => c.socketId !== targetSocketId));
          callsRef.current.delete(targetSocketId);
        });
        callsRef.current.set(targetSocketId, call);
      });
    } catch {
      alert('Camera permission is needed to share your video bubble.');
    }
  };

  const toggleMic = () => {
    if (!localStreamRef.current) return;
    const next = !micOn;
    localStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
    getSocket().emit('camera_state_changed', {
      roomId,
      cameraPeerId: myCamPeerIdRef.current,
      enabled: camOn,
      micEnabled: next,
    });
  };

  const hasAnyCam = camOn || remoteCams.length > 0;

  // On mobile portrait: clean horizontal bar below the reaction bar (never covers the movie)
  // On desktop (lg:) and mobile landscape: floating bottom-left overlay
  const wrapperClass = isMobileLandscape
    ? 'pointer-events-none absolute bottom-3 left-3 z-20 flex flex-col-reverse items-start gap-2'
    : 'pointer-events-auto lg:pointer-events-none flex items-center gap-2 px-3 py-2 bg-zinc-900/60 border-t border-zinc-800 shrink-0 overflow-x-auto lg:border-t-0 lg:bg-transparent lg:p-0 lg:overflow-visible lg:absolute lg:bottom-14 lg:left-3 lg:z-20 lg:flex-col-reverse lg:items-start';

  return (
    <div className={wrapperClass}>
      {/* Compact Camera Controls Pill */}
      <div className="pointer-events-auto flex items-center gap-1.5 bg-zinc-900/80 backdrop-blur-md border border-zinc-700/70 rounded-full p-1 shadow-lg shrink-0">
        <button
          type="button"
          onClick={toggleCamera}
          aria-label={camOn ? 'Turn camera off' : 'Turn camera on'}
          className={`p-1.5 rounded-full transition ${
            camOn ? 'bg-indigo-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          {camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
        </button>

        {camOn && (
          <button
            type="button"
            onClick={toggleMic}
            aria-label={micOn ? 'Mute mic' : 'Unmute mic'}
            className={`p-1.5 rounded-full transition ${
              micOn ? 'bg-emerald-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          </button>
        )}

        {hasAnyCam && (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Show cameras' : 'Hide cameras'}
            className="p-1.5 rounded-full text-zinc-300 hover:bg-zinc-800 transition"
          >
            {collapsed ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      {/* Collapsible Video Bubbles */}
      {hasAnyCam && !collapsed && (
        <div className="pointer-events-auto flex items-center lg:flex-wrap gap-2">
          {camOn && (
            <div className="relative w-14 h-14 sm:w-16 sm:h-16 lg:w-24 lg:h-24 rounded-2xl overflow-hidden border-2 border-indigo-500/80 bg-zinc-950 shadow-xl shrink-0">
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className="w-full h-full object-cover scale-x-[-1]"
              />
              <span className="absolute bottom-0.5 left-1 lg:bottom-1 lg:left-1.5 text-[9px] font-medium bg-black/60 text-white px-1.5 py-0.5 rounded-full">
                You
              </span>
            </div>
          )}

          {remoteCams.map((cam) => (
            <RemoteCamBubble key={cam.socketId} cam={cam} />
          ))}
        </div>
      )}
    </div>
  );
}

function RemoteCamBubble({ cam }: { cam: RemoteCam }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = cam.stream;
    }
  }, [cam.stream]);

  return (
    <div className="relative w-14 h-14 sm:w-16 sm:h-16 lg:w-24 lg:h-24 rounded-2xl overflow-hidden border-2 border-zinc-700 bg-zinc-950 shadow-xl shrink-0">
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={!cam.micEnabled}
        className="w-full h-full object-cover"
      />
      <span className="absolute bottom-0.5 left-1 lg:bottom-1 lg:left-1.5 text-[9px] font-medium bg-black/60 text-white px-1.5 py-0.5 rounded-full truncate max-w-[85%]">
        {cam.name}
      </span>
    </div>
  );
}