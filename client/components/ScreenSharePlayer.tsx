'use client';

import { useEffect, useRef, useState } from 'react';
import { MonitorUp, StopCircle, Wifi, Volume2, VolumeX, RefreshCw } from 'lucide-react';
import type Peer from 'peerjs';
import type { MediaConnection } from 'peerjs';
import { getSocket } from '@/lib/socket';

interface ScreenSharePlayerProps {
  roomId: string;
  isHost: boolean;
  users: Array<{ socketId: string; name: string; peerId?: string | null; isHost: boolean }>;
  isMobileLandscape?: boolean;
}

type QualityPreset = '480p' | '720p' | '1080p';

const QUALITY_CONFIG: Record<
  QualityPreset,
  { width: number; height: number; frameRate: number; maxBitrate: number; label: string }
> = {
  '480p': {
    width: 854,
    height: 480,
    frameRate: 24,
    maxBitrate: 800_000,
    label: '480p Saver',
  },
  '720p': {
    width: 1280,
    height: 720,
    frameRate: 30,
    maxBitrate: 2_000_000,
    label: '720p Std',
  },
  '1080p': {
    width: 1920,
    height: 1080,
    frameRate: 30,
    maxBitrate: 4_500_000,
    label: '1080p HD',
  },
};

export default function ScreenSharePlayer({
  roomId,
  isHost,
  users,
  isMobileLandscape = false,
}: ScreenSharePlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const peerRef = useRef<Peer | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const callsRef = useRef<Record<string, MediaConnection>>({});
  const isSharingRef = useRef(false);
  const qualityRef = useRef<QualityPreset>('720p');

  const [myPeerId, setMyPeerId] = useState<string | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [quality, setQuality] = useState<QualityPreset>('720p');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live' | 'reconnecting'>('idle');
  const [isMutedOverlay, setIsMutedOverlay] = useState(false);

  // Keep refs in sync with latest state for socket listeners
  useEffect(() => {
    isSharingRef.current = isSharing;
  }, [isSharing]);

  useEffect(() => {
    qualityRef.current = quality;
  }, [quality]);

  // Apply dynamic bitrate cap to all active viewer connections
  const applyBitrate = async (preset: QualityPreset) => {
    const cfg = QUALITY_CONFIG[preset];
    for (const call of Object.values(callsRef.current)) {
      const pc = call.peerConnection;
      if (!pc) continue;
      for (const sender of pc.getSenders()) {
        if (sender.track?.kind === 'video') {
          const params = sender.getParameters();
          if (!params.encodings || params.encodings.length === 0) {
            params.encodings = [{}];
          }
          params.encodings[0].maxBitrate = cfg.maxBitrate;
          params.degradationPreference = 'maintain-resolution';
          await sender.setParameters(params).catch(() => {});
        }
      }
    }
  };

  const callViewer = (viewerPeerId: string, stream: MediaStream) => {
    if (!peerRef.current) return;
    if (callsRef.current[viewerPeerId]) {
      callsRef.current[viewerPeerId].close();
      delete callsRef.current[viewerPeerId];
    }
    const call = peerRef.current.call(viewerPeerId, stream);
    callsRef.current[viewerPeerId] = call;
    call.on('close', () => {
      delete callsRef.current[viewerPeerId];
    });
    setTimeout(() => applyBitrate(qualityRef.current), 800);
  };

  // Initialize PeerJS dynamically (browser-only)
  useEffect(() => {
    let active = true;

    (async () => {
      const { default: PeerJS } = await import('peerjs');
      if (!active) return;

      const peer = new PeerJS({
        config: {
          iceServers: [
            { urls: 'stun:stun.relay.metered.ca:80' },
            ...(process.env.NEXT_PUBLIC_TURN_USERNAME && process.env.NEXT_PUBLIC_TURN_PASSWORD
              ? [
                  {
                    urls: 'turn:standard.relay.metered.ca:80',
                    username: process.env.NEXT_PUBLIC_TURN_USERNAME,
                    credential: process.env.NEXT_PUBLIC_TURN_PASSWORD,
                  },
                  {
                    urls: 'turn:standard.relay.metered.ca:80?transport=tcp',
                    username: process.env.NEXT_PUBLIC_TURN_USERNAME,
                    credential: process.env.NEXT_PUBLIC_TURN_PASSWORD,
                  },
                  {
                    urls: 'turn:standard.relay.metered.ca:443',
                    username: process.env.NEXT_PUBLIC_TURN_USERNAME,
                    credential: process.env.NEXT_PUBLIC_TURN_PASSWORD,
                  },
                  {
                    urls: 'turns:standard.relay.metered.ca:443?transport=tcp',
                    username: process.env.NEXT_PUBLIC_TURN_USERNAME,
                    credential: process.env.NEXT_PUBLIC_TURN_PASSWORD,
                  },
                ]
              : []),
          ],
        },
      });

      peerRef.current = peer;

      peer.on('open', (id) => {
        if (!active) return;
        setMyPeerId(id);
        const socket = getSocket();
        socket.emit('register_peer', { roomId, peerId: id });

        if (!isHost) {
          socket.emit('request_screen_share', { roomId, viewerPeerId: id });
        }
      });

      peer.on('call', (call) => {
        setStatus('connecting');
        call.answer();
        call.on('stream', (remoteStream) => {
          const video = videoRef.current;
          if (!video) return;

          video.srcObject = remoteStream;
          video.muted = false;

          video
            .play()
            .then(() => {
              setStatus('live');
              setIsMutedOverlay(false);
            })
            .catch(() => {
              video.muted = true;
              video.play().catch(() => {});
              setStatus('live');
              setIsMutedOverlay(true);
            });
        });

        call.on('close', () => setStatus('idle'));
        call.on('error', () => setStatus('reconnecting'));
      });

      peer.on('disconnected', () => {
        setStatus('reconnecting');
        peer.reconnect();
      });
    })();

    return () => {
      active = false;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      Object.values(callsRef.current).forEach((c) => c.close());
      callsRef.current = {};
      peerRef.current?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  useEffect(() => {
    const socket = getSocket();

    const handlePeerOrRequest = (peerId: string) => {
      if (isHost && isSharingRef.current && localStreamRef.current && peerId !== myPeerId) {
        callViewer(peerId, localStreamRef.current);
      }
    };

    socket.on('peer_registered', ({ peerId }: { peerId: string }) => {
      handlePeerOrRequest(peerId);
    });

    socket.on('viewer_needs_screen', ({ viewerPeerId }: { viewerPeerId: string }) => {
      handlePeerOrRequest(viewerPeerId);
    });

    socket.on('host_started_screen', () => {
      if (!isHost && myPeerId) {
        setStatus('connecting');
        socket.emit('request_screen_share', { roomId, viewerPeerId: myPeerId });
      }
    });

    socket.on('host_stopped_screen', () => {
      if (!isHost) {
        if (videoRef.current) videoRef.current.srcObject = null;
        setStatus('idle');
        setIsMutedOverlay(false);
      }
    });

    return () => {
      socket.off('peer_registered');
      socket.off('viewer_needs_screen');
      socket.off('host_started_screen');
      socket.off('host_stopped_screen');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, myPeerId, roomId]);

  const startSharing = async () => {
    const cfg = QUALITY_CONFIG[quality];
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: cfg.width },
          height: { ideal: cfg.height },
          frameRate: { ideal: cfg.frameRate, max: cfg.frameRate },
        },
        audio: true,
      });

      localStreamRef.current = stream;
      isSharingRef.current = true;
      setIsSharing(true);
      setStatus('live');

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.muted = true;
        await videoRef.current.play();
      }

      stream.getVideoTracks()[0].addEventListener('ended', () => {
        stopSharing();
      });

      users.forEach((u) => {
        if (u.peerId && u.peerId !== myPeerId) {
          callViewer(u.peerId, stream);
        }
      });

      getSocket().emit('screen_share_started', {
        roomId,
        hostPeerId: myPeerId,
        quality,
      });
    } catch {
      // User cancelled picker or denied permission
    }
  };

  const stopSharing = () => {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    isSharingRef.current = false;
    Object.values(callsRef.current).forEach((c) => c.close());
    callsRef.current = {};
    if (videoRef.current) videoRef.current.srcObject = null;
    setIsSharing(false);
    setStatus('idle');
    getSocket().emit('screen_share_stopped', { roomId });
  };

  const handleQualityChange = async (next: QualityPreset) => {
    setQuality(next);
    if (isSharing) {
      await applyBitrate(next);
    }
  };

  const handleUnmute = () => {
    if (videoRef.current) {
      videoRef.current.muted = false;
      videoRef.current.play().catch(() => {});
      setIsMutedOverlay(false);
    }
  };

  return (
    <div className="flex flex-col h-full w-full bg-black min-h-0">
      {/* Host Controls Bar (Hidden in mobile landscape so video fills screen) */}
      {!isMobileLandscape && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-zinc-900/90 border-b border-zinc-800 shrink-0">
          {isHost ? (
            <>
              <div className="flex items-center gap-2">
                {!isSharing ? (
                  <button
                    onClick={startSharing}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-xs font-medium rounded-lg transition"
                  >
                    <MonitorUp className="w-3.5 h-3.5" />
                    Share VLC Window
                  </button>
                ) : (
                  <button
                    onClick={stopSharing}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-500 text-xs font-medium rounded-lg transition"
                  >
                    <StopCircle className="w-3.5 h-3.5" />
                    Stop Sharing
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-lg border border-zinc-800">
                <Wifi className="w-3.5 h-3.5 text-zinc-400 mx-1 hidden sm:block" />
                {(['480p', '720p', '1080p'] as QualityPreset[]).map((q) => (
                  <button
                    key={q}
                    onClick={() => handleQualityChange(q)}
                    className={`px-2 py-1 text-[11px] rounded-md transition ${
                      quality === q
                        ? 'bg-indigo-600 text-white font-medium'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {QUALITY_CONFIG[q].label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between w-full">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <span
                  className={`w-2 h-2 rounded-full ${
                    status === 'live'
                      ? 'bg-emerald-400'
                      : status === 'reconnecting'
                      ? 'bg-amber-400 animate-pulse'
                      : 'bg-zinc-600'
                  }`}
                />
                <span>
                  {status === 'live'
                    ? 'Watching live screen share'
                    : status === 'connecting'
                    ? 'Connecting to host stream...'
                    : status === 'reconnecting'
                    ? 'Reconnecting...'
                    : 'Waiting for Host to share VLC window...'}
                </span>
              </div>

              {status === 'live' && isMutedOverlay && (
                <button
                  onClick={handleUnmute}
                  className="flex items-center gap-1 px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-semibold rounded-md transition"
                >
                  <VolumeX className="w-3.5 h-3.5" />
                  Unmute
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Video Stage */}
      <div className="relative flex-1 w-full bg-black min-h-0 flex items-center justify-center">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          controls={false}
          className={`w-full h-full object-contain ${
            status === 'live' ? 'block' : 'hidden'
          }`}
        />

        {status === 'idle' && (
          <div className="text-center px-4 space-y-1.5 text-zinc-500 text-xs sm:text-sm">
            {isHost ? (
              <>
                <p className="text-zinc-300 font-medium">Ready to share your VLC movie</p>
                <p>
                  Click <strong className="text-indigo-400">Share VLC Window</strong> above and make sure to check{' '}
                  <strong className="text-zinc-200">&ldquo;Also share system/tab audio&rdquo;</strong>.
                </p>
              </>
            ) : (
              <p>Waiting for the Host to start sharing their screen.</p>
            )}
          </div>
        )}

        {status === 'connecting' && (
          <div className="absolute inset-0 bg-zinc-900/60 animate-pulse flex flex-col items-center justify-center gap-3 z-10">
            <div className="w-12 h-12 rounded-full border-2 border-indigo-500/30 border-t-indigo-400 animate-spin" />
            <p className="text-xs text-zinc-300">Connecting to host stream...</p>
          </div>
        )}

        {status === 'reconnecting' && (
          <div className="absolute top-3 left-3 flex items-center gap-2 bg-zinc-900/90 border border-amber-500/40 text-amber-300 text-xs px-3 py-1.5 rounded-full">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>Reconnecting stream...</span>
          </div>
        )}

        {/* Small non-blocking Unmute pill if browser auto-muted */}
        {!isHost && status === 'live' && isMutedOverlay && (
          <button
            onClick={handleUnmute}
            className="absolute bottom-14 left-1/2 -translate-x-1/2 flex items-center gap-2 px-4 py-2 bg-zinc-900/90 border border-indigo-500/60 hover:bg-zinc-800 text-white text-xs font-medium rounded-full shadow-lg z-20 transition"
          >
            <Volume2 className="w-4 h-4 text-indigo-400" />
            Stream is live — Tap to unmute
          </button>
        )}
      </div>
    </div>
  );
}