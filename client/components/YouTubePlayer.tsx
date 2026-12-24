'use client';

import { useEffect, useRef, useState } from 'react';
import { Play, RefreshCw, Link2, Loader2 } from 'lucide-react';
import { getSocket } from '@/lib/socket';

declare global {
  interface Window {
    YT: any;
    onYouTubeIframeAPIReady: () => void;
  }
}

interface YouTubePlayerProps {
  roomId: string;
  isHost: boolean;
  initialVideoId: string | null;
  isMobileLandscape?:  boolean;
}

function extractYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match ? match[1] : null;
}

export default function YouTubePlayer({
  roomId,
  isHost,
  initialVideoId,
  isMobileLandscape = false,
}: YouTubePlayerProps) {
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const isSyncingRef = useRef(false);

  const [urlInput, setUrlInput] = useState('');
  const [videoId, setVideoId] = useState<string | null>(initialVideoId);
  const [unlocked, setUnlocked] = useState(false); // Mobile autoplay unlock
  const [bufferingUsers, setBufferingUsers] = useState<Record<string, string>>({});

  useEffect(() => {
    if (initialVideoId){
      setVideoId(initialVideoId);
    }
  }, [initialVideoId]);

  // Helper to temporarily suppress outgoing events when applying remote sync
  const runSyncedAction = (fn: () => void) => {
    isSyncingRef.current = true;
    fn();
    setTimeout(() => {
      isSyncingRef.current = false;
    }, 500);
  };

  // Load YouTube IFrame API script once
  useEffect(() => {
    if (window.YT?.Player) return;
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.body.appendChild(tag);
  }, []);

  // Initialize / update the player when videoId changes
  useEffect(() => {
    if (!videoId) return;

    const initPlayer = () => {
      if (!playerContainerRef.current || !window.YT?.Player) return;

      if (playerRef.current) {
        runSyncedAction(() => playerRef.current.loadVideoById(videoId));
        return;
      }

      playerRef.current = new window.YT.Player(playerContainerRef.current, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 0,
          rel: 0,
          modestbranding: 1,
          playsinline: 1, // Crucial for iOS Safari so it doesn't hijack fullscreen
        },
        events: {
          onStateChange: (event: any) => {
            if (isSyncingRef.current) return;
            const socket = getSocket();
            const currentTime = event.target.getCurrentTime();

            if (event.data === window.YT.PlayerState.PLAYING) {
              socket.emit('viewer_ready', { roomId });
              socket.emit('video_play', { roomId, time: currentTime });
            } else if (event.data === window.YT.PlayerState.PAUSED) {
              socket.emit('video_pause', { roomId, time: currentTime });
            } else if (event.data === window.YT.PlayerState.BUFFERING) {
              socket.emit('viewer_buffering', { roomId });
            }
          },
        },
      });
    };

    if (window.YT?.Player) {
      initPlayer();
    } else {
      window.onYouTubeIframeAPIReady = initPlayer;
    }
  }, [videoId, roomId]);

  // Listen to Socket.io sync events
  useEffect(() => {
    const socket = getSocket();

    socket.on('video_changed', ({ videoId: nextId }: { videoId: string }) => {
      setVideoId(nextId);
    });

    socket.on('sync_play', ({ time }: { time: number }) => {
      if (!playerRef.current || !unlocked) return;
      runSyncedAction(() => {
        if (Math.abs(playerRef.current.getCurrentTime() - time) > 1.5) {
          playerRef.current.seekTo(time, true);
        }
        playerRef.current.playVideo();
      });
    });

    socket.on('sync_pause', ({ time }: { time: number }) => {
      if (!playerRef.current) return;
      runSyncedAction(() => {
        playerRef.current.seekTo(time, true);
        playerRef.current.pauseVideo();
      });
    });

    socket.on('sync_seek', ({ time }: { time: number }) => {
      if (!playerRef.current) return;
      runSyncedAction(() => {
        playerRef.current.seekTo(time, true);
      });
    });

    socket.on('user_buffering', ({ socketId, userName }: { socketId: string; userName: string }) => {
      setBufferingUsers((prev) => ({ ...prev, [socketId]: userName }));
    });

    socket.on('user_ready', ({ socketId }: { socketId: string }) => {
      setBufferingUsers((prev) => {
        const copy = { ...prev };
        delete copy[socketId];
        return copy;
      });
    });

    socket.on('host_sync_request', ({ requesterId }: { requesterId: string }) => {
      if (!playerRef.current) return;
      const state = playerRef.current.getPlayerState();
      socket.emit('host_sync_response', {
        requesterId,
        time: playerRef.current.getCurrentTime(),
        isPlaying: state === window.YT.PlayerState.PLAYING,
      });
    });

    socket.on('force_sync', ({ time, isPlaying }: { time: number; isPlaying: boolean }) => {
      if (!playerRef.current) return;
      runSyncedAction(() => {
        playerRef.current.seekTo(time, true);
        if (isPlaying) playerRef.current.playVideo();
        else playerRef.current.pauseVideo();
      });
    });

    return () => {
      socket.off('video_changed');
      socket.off('sync_play');
      socket.off('sync_pause');
      socket.off('sync_seek');
      socket.off('user_buffering');
      socket.off('user_ready');
      socket.off('host_sync_request');
      socket.off('force_sync');
    };
  }, [unlocked]);

  const handleLoadVideo = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedId = extractYouTubeId(urlInput);
    if (!parsedId) {
      alert('Paste a valid YouTube link or 11-character video ID.');
      return;
    }
    setUnlocked(true);
    getSocket().emit('change_video', { roomId, videoId: parsedId });
    setUrlInput('');
  };

  const handleUnlockAndSync = () => {
    setUnlocked(true);
    getSocket().emit('request_sync', { roomId });
  };

  const handleManualResync = () => {
    getSocket().emit('request_sync', { roomId });
  };

  const bufferingNames = Object.values(bufferingUsers);

  return (
    <div className="flex flex-col h-full w-full bg-black min-h-0">
      {/* URL Bar */}
      {!isMobileLandscape && (
        <form
          onSubmit={handleLoadVideo}
          className="flex items-center gap-2 px-3 py-2 bg-zinc-900/90 border-b border-zinc-800 shrink-0"
        >
          <Link2 className="w-4 h-4 text-zinc-400 shrink-0" />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Paste YouTube URL (e.g., https://youtu.be/...)"
            className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-xs font-medium rounded-lg transition shrink-0"
          >
            Load
          </button>
          {!isHost && videoId && (
            <button
              type="button"
              onClick={handleManualResync}
              title="Sync with Host"
              className="flex items-center gap-1 px-2.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-xs rounded-lg transition shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sync</span>
            </button>
          )}
        </form>
      )}
      {/* Player Area */}
      <div className="relative flex-1 w-full bg-black min-h-0">
        {!videoId ? (
          <div className="h-full flex flex-col items-center justify-center text-zinc-500 text-sm px-4 text-center gap-2">
            <p>Paste a YouTube link above to start watching together.</p>
          </div>
        ) : (
          <div className="w-full h-full">
            <div ref={playerContainerRef} className="w-full h-full" />
          </div>
        )}

        {/* Mobile / Browser Autoplay Unlock Overlay */}
        {videoId && !unlocked && (
          <div className="absolute inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-20">
            <button
              onClick={handleUnlockAndSync}
              className="flex items-center gap-2 px-5 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-medium rounded-full shadow-xl transition text-sm"
            >
              <Play className="w-4 h-4 fill-white" />
              Tap to Join &amp; Sync
            </button>
          </div>
        )}

        {/* Buffering Status Banner */}
        {bufferingNames.length > 0 && (
          <div className="absolute top-3 left-3 flex items-center gap-2 bg-zinc-900/90 border border-amber-500/40 text-amber-300 text-xs px-3 py-1.5 rounded-full z-10">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Waiting for {bufferingNames.join(', ')} to buffer...</span>
          </div>
        )}
      </div>
    </div>
  );
}