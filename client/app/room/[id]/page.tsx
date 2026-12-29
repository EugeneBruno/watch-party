'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import {Send, Users, Copy,  Check,Film,  Crown, PlaySquare,  MonitorUp,  MessageSquare,  X,  Maximize,  Minimize,  Mic,  Trash2,} from 'lucide-react';
import YouTubePlayer from '@/components/YouTubePlayer';
import ScreenSharePlayer from '@/components/ScreenSharePlayer';
import RoomSkeleton from '@/components/RoomSkeleton';
import VoiceNoteBubble from '@/components/VoiceNoteBubble';
import CameraBubbles from '@/components/CameraBubbles';
import { getSocket } from '@/lib/socket';

interface User {
  socketId: string;
  name: string;
  isHost: boolean;
}

interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  system?: boolean;
  audioData?: string;
  mimeType?: string;
  duration?: number;
}

interface FloatingReaction {
  id: string;
  emoji: string;
}

const REACTIONS = ['😂', '🔥', '😮', '❤️', '👏'];

function RoomContent() {
  const { id: roomId } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const userName = searchParams.get('name') || '';

  const [users, setUsers] = useState<User[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const recordSecondsRef = useRef(0);
  const cancelRecordRef = useRef(false);

  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(true);
  const [initialVideoId, setInitialVideoId] = useState<string | null>(null);
  const [mySocketId, setMySocketId] = useState<string>('');
  const [mode, setMode] = useState<'youtube' | 'screen'>('youtube');
  const [displayName, setDisplayName] = useState(userName);
  const [nameDraft, setNameDraft] = useState('');

  // Mobile landscape theater mode states
  const [isMobileLandscape, setIsMobileLandscape] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<ChatMessage | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const autoCloseTimerRef = useRef<NodeJS.Timeout | null>(null);
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);
  const drawerOpenRef = useRef(false);
  const isMobileLandscapeRef = useRef(false);

  useEffect(() => {
    drawerOpenRef.current = drawerOpen;
  }, [drawerOpen]);

  useEffect(() => {
    isMobileLandscapeRef.current = isMobileLandscape;
  }, [isMobileLandscape]);

  // Listen for fullscreen changes
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await stageRef.current?.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // iOS Safari/Brave blocks arbitrary element fullscreen; silently ignore
    }
  };

  // Detect mobile landscape (wide & short viewport)
  useEffect(() => {
    const mq = window.matchMedia('(orientation: landscape) and (max-height: 500px)');
    const update = () => {
      setIsMobileLandscape(mq.matches);
      if (!mq.matches) setDrawerOpen(false);
    };
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Reset the 5-second inactivity timer whenever user interacts with the drawer
  const resetAutoCloseTimer = useCallback(() => {
    if (autoCloseTimerRef.current) clearTimeout(autoCloseTimerRef.current);
    if (!isMobileLandscapeRef.current || !drawerOpenRef.current) return;
    autoCloseTimerRef.current = setTimeout(() => {
      setDrawerOpen(false);
    }, 5000);
  }, []);

  const openDrawer = () => {
    setToastMsg(null);
    setDrawerOpen(true);
    setTimeout(() => resetAutoCloseTimer(), 50);
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    if (autoCloseTimerRef.current) clearTimeout(autoCloseTimerRef.current);
  };

  // Start / clear auto-close timer when drawerOpen toggles
  useEffect(() => {
    if (isMobileLandscape && drawerOpen) {
      resetAutoCloseTimer();
    } else if (autoCloseTimerRef.current) {
      clearTimeout(autoCloseTimerRef.current);
    }
    return () => {
      if (autoCloseTimerRef.current) clearTimeout(autoCloseTimerRef.current);
    };
  }, [isMobileLandscape, drawerOpen, resetAutoCloseTimer]);

  const getSupportedAudioMime = () => {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = [
      'audio/mp4',
      'audio/webm;codecs=opus',
      'audio/webm',
    ];
    return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
  };

  const stopRecordTimer = () => {
    if (recordIntervalRef.current) {
      clearInterval(recordIntervalRef.current);
      recordIntervalRef.current = null;
    }
  };

  const startRecording = async () => {
    resetAutoCloseTimer();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = getSupportedAudioMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recordSecondsRef.current = 0;
      cancelRecordRef.current = false;
      setRecordSeconds(0);
      setIsRecording(true);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        stopRecordTimer();
        stream.getTracks().forEach((t) => t.stop());
        setIsRecording(false);

        if (cancelRecordRef.current || audioChunksRef.current.length === 0) return;

        const finalType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: finalType });
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64 = reader.result as string;
          getSocket().emit('send_voice_note', {
            roomId,
            audioData: base64,
            mimeType: finalType,
            duration: Math.max(recordSecondsRef.current, 1),
          });
          if (isMobileLandscapeRef.current) closeDrawer();
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      recordIntervalRef.current = setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordSeconds(recordSecondsRef.current);
        resetAutoCloseTimer();
        // Auto-stop at 45s to keep payload light
        if (recordSecondsRef.current >= 45) {
          recorder.stop();
        }
      }, 1000);
    } catch {
      alert('Microphone permission is needed to send voice notes.');
    }
  };

  const sendRecording = () => {
    cancelRecordRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelRecording = () => {
    cancelRecordRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  useEffect(() => {
    if (!displayName) return;

    const socket = getSocket();
    socket.connect();

    socket.emit('join_room', { roomId, userName: displayName }, (res: any) => {
      if (res?.error) {
        setError(res.error);
        setIsJoining(false);
        return;
      }
      if (res?.room) {
        setUsers(res.room.users);
        setInitialVideoId(res.room.videoId || null);
        setMode(res.room.mode || 'youtube');
        setMySocketId(socket.id || '');
        setIsJoining(false);
      }
    });

    socket.on('mode_changed', ({ mode: nextMode }: { mode: 'youtube' | 'screen' }) => {
      setMode(nextMode);
    });

    socket.on('user_joined', ({ user, users }) => {
      setUsers(users);
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `${user.name} joined the room`,
          timestamp: Date.now(),
          system: true,
        },
      ]);
    });

    socket.on('user_left', ({ userName: leftName, users }) => {
      setUsers(users);
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `${leftName} left the room`,
          timestamp: Date.now(),
          system: true,
        },
      ]);
    });

    socket.on('receive_message', (msg: ChatMessage) => {
      setMessages((prev) => [...prev, msg]);

      // In mobile landscape, show a pop-up toast if the chat drawer is closed
      if (isMobileLandscapeRef.current && !drawerOpenRef.current && !msg.system) {
        setToastMsg(msg);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => {
          setToastMsg(null);
        }, 4000);
      }
    });

    socket.on('user_typing', ({ userName: typer, isTyping }) => {
      setTypingUser(isTyping ? typer : null);
    });

    socket.on('receive_reaction', ({ id, emoji }: FloatingReaction) => {
      setReactions((prev) => [...prev, { id, emoji }]);
      setTimeout(() => {
        setReactions((prev) => prev.filter((r) => r.id !== id));
      }, 2200);
    });

    return () => {
      socket.emit('leave_room');
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [roomId, displayName]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, drawerOpen]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const socket = getSocket();
    socket.emit('send_message', { roomId, text: input });
    socket.emit('typing', { roomId, isTyping: false });
    setInput('');

    // Auto-close drawer right after sending in mobile landscape
    if (isMobileLandscape) {
      closeDrawer();
    }
  };

  const handleInputChange = (val: string) => {
    setInput(val);
    resetAutoCloseTimer();
    const socket = getSocket();
    socket.emit('typing', { roomId, isTyping: true });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing', { roomId, isTyping: false });
    }, 1200);
  };

  const sendReaction = (emoji: string) => {
    getSocket().emit('send_reaction', { roomId, emoji });
  };

  const copyInvite = () => {
    navigator.clipboard.writeText(`${window.location.origin}/room/${roomId}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const isHost = users.some((u) => u.socketId === mySocketId && u.isHost);

  if (!displayName) {
    return (
      <div className="h-dvh bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = nameDraft.trim();
            if (!trimmed) return;
            setDisplayName(trimmed);
            router.replace(`/room/${roomId}?name=${encodeURIComponent(trimmed)}`);
          }}
          className="w-full max-w-sm bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center gap-2 text-indigo-400">
            <Film className="w-5 h-5" />
            <h1 className="text-base font-semibold text-zinc-100">Join Watch Party</h1>
          </div>
          <p className="text-xs text-zinc-400">
            Room: <code className="text-indigo-300 bg-zinc-950 px-2 py-0.5 rounded">{roomId}</code>
          </p>
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            placeholder="Enter your name"
            autoFocus
            maxLength={24}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-sm font-medium rounded-xl transition"
          >
            Join Room
          </button>
        </form>
      </div>
    );
  }

  if (isJoining && !error) {
    return <RoomSkeleton />;
  }

  if (error) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-4 gap-4">
        <p className="text-red-400 text-sm">{error}</p>
        <button
          onClick={() => router.push('/')}
          className="px-4 py-2 bg-zinc-800 rounded-lg text-sm"
        >
          Back Home
        </button>
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      className="relative h-dvh bg-zinc-950 text-zinc-100 flex flex-col lg:flex-row overflow-hidden"
    >
      {/* VIDEO STAGE: Full screen in mobile landscape, 16:9 stacked in portrait, 75% on desktop */}
      <section
        className={`relative bg-black flex flex-col shrink-0 ${
          isMobileLandscape
            ? 'w-full h-dvh'
            : 'w-full lg:w-[75%] lg:h-full border-b lg:border-b-0 lg:border-r border-zinc-800'
        }`}
      >
        {/* Top Bar (Hidden in mobile landscape so video fills screen) */}
        {!isMobileLandscape && (
          <header className="flex items-center justify-between px-4 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] bg-zinc-900/80 border-b border-zinc-800 z-10 shrink-0">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Film className="w-4 h-4 text-indigo-400" />
              <span>Room:</span>
              <code className="text-indigo-300 bg-zinc-950 px-2 py-0.5 rounded text-xs">
                {roomId}
              </code>
            </div>

            <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 ml-2">
              <button
                onClick={() => getSocket().emit('switch_mode', { roomId, mode: 'youtube' })}
                className={`flex items-center gap-1 px-2 py-1 text-[11px] rounded-md transition ${
                  mode === 'youtube' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <PlaySquare className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">YouTube</span>
              </button>
              <button
                onClick={() => getSocket().emit('switch_mode', { roomId, mode: 'screen' })}
                className={`flex items-center gap-1 px-2 py-1 text-[11px] rounded-md transition ${
                  mode === 'screen' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <MonitorUp className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">VLC Share</span>
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-zinc-400">
                <Users className="w-3.5 h-3.5" />
                <span>{users.length}/4</span>
              </div>
              <button
                onClick={copyInvite}
                className="flex items-center gap-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 px-2.5 py-1.5 rounded-lg transition"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copied ? 'Copied' : 'Invite'}
              </button>
            </div>
          </header>
        )}

        {/* Video Container */}
        <div
          className={`relative w-full min-h-0 bg-black ${
            isMobileLandscape ? 'flex-1 h-full' : 'aspect-[16/10] sm:aspect-video lg:aspect-auto lg:flex-1'
          }`}
        >
          {mode === 'youtube' ? (
            <YouTubePlayer
              roomId={roomId}
              isHost={isHost}
              initialVideoId={initialVideoId}
              isMobileLandscape={isMobileLandscape}
            />
          ) : (
            <ScreenSharePlayer
              roomId={roomId}
              isHost={isHost}
              users={users}
              isMobileLandscape={isMobileLandscape}
            />
          )}
          

          {/* Floating Emoji Reactions */}
          <div className="pointer-events-none absolute bottom-4 right-6 flex flex-col items-end gap-1 z-20">
            {reactions.map((r) => (
              <span key={r.id} className="text-3xl animate-bounce">
                {r.emoji}
              </span>
            ))}
          </div>

          {/* Mobile Landscape: Floating Fullscreen + Chat Toggle Buttons (top-right) */}
          {isMobileLandscape && !drawerOpen && (
            <div className="absolute top-3 right-3 z-30 flex items-center gap-2">
              <button
                onClick={toggleFullscreen}
                className="p-2 bg-zinc-900/75 hover:bg-zinc-800/90 backdrop-blur-md border border-zinc-700/70 rounded-full text-white shadow-lg transition"
                aria-label="Toggle fullscreen"
              >
                {isFullscreen ? (
                  <Minimize className="w-3.5 h-3.5" />
                ) : (
                  <Maximize className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                onClick={openDrawer}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-900/75 hover:bg-zinc-800/90 backdrop-blur-md border border-zinc-700/70 rounded-full text-xs text-white shadow-lg transition"
              >
                <MessageSquare className="w-3.5 h-3.5 text-indigo-400" />
                Chat
              </button>
            </div>
          )}

          {/* Mobile Landscape: Pop-up Chat Notification Toast */}
          {isMobileLandscape && !drawerOpen && toastMsg && (
            <button
              onClick={openDrawer}
              className="absolute bottom-4 right-4 z-30 max-w-[55vw] text-left bg-zinc-900/85 hover:bg-zinc-800 backdrop-blur-md border border-indigo-500/50 rounded-2xl px-3.5 py-2 shadow-2xl transition animate-in fade-in slide-in-from-bottom-2"
            >
              <p className="text-[11px] font-semibold text-indigo-400">{toastMsg.senderName}</p>
              <p className="text-xs text-zinc-100 truncate">
                {toastMsg.audioData ? `🎤 Voice note (${toastMsg.duration || 1}s)` : toastMsg.text}
              </p>
            </button>
          )}
        </div>

        {/* Quick Reaction Bar (Hidden in mobile landscape) */}
        {!isMobileLandscape && (
          <div className="flex items-center justify-center gap-2 py-2 bg-zinc-900/70 border-t border-zinc-800 shrink-0">
            {REACTIONS.map((emoji) => (
              <button
                key={emoji}
                onClick={() => sendReaction(emoji)}
                className="text-lg hover:scale-125 active:scale-95 transition px-1.5"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
        <CameraBubbles roomId={roomId} users={users} mySocketId={mySocketId} isMobileLandscape={isMobileLandscape} />
      </section>

      {/* CHAT SIDEBAR: Inline on portrait/desktop, slide-over right drawer in mobile landscape */}
      <aside
        onClick={resetAutoCloseTimer}
        onTouchStart={resetAutoCloseTimer}
        className={
          isMobileLandscape
            ? `fixed top-0 right-0 h-dvh w-[320px] max-w-[85vw] z-40 flex flex-col bg-zinc-900/95 backdrop-blur-md border-l border-zinc-800 shadow-2xl transition-transform duration-300 ${
                drawerOpen ? 'translate-x-0' : 'translate-x-full pointer-events-none'
              }`
            : 'flex-1 lg:w-[25%] flex flex-col bg-zinc-900 min-h-0'
        }
      >
        {/* Participants Strip (+ Close button in mobile landscape) */}
        <div className="px-3 py-2 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 overflow-x-auto">
            {users.map((u) => (
              <span
                key={u.socketId}
                className="inline-flex items-center gap-1 text-[11px] bg-zinc-800 px-2 py-1 rounded-full whitespace-nowrap"
              >
                {u.isHost && <Crown className="w-3 h-3 text-amber-400" />}
                {u.name}
              </span>
            ))}
          </div>
          {isMobileLandscape && (
            <button
              onClick={closeDrawer}
              className="p-1 text-zinc-400 hover:text-white rounded-lg shrink-0"
              aria-label="Close chat"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Messages List (scrolling resets 5s auto-close timer) */}
        <div
          onScroll={resetAutoCloseTimer}
          className="flex-1 overflow-y-auto p-3 space-y-2.5 text-sm min-h-0"
        >
          {messages.map((m) =>
            m.system ? (
              <div key={m.id} className="text-center text-[11px] text-zinc-500 my-1">
                {m.text}
              </div>
            ) : (
              <div key={m.id} className="flex flex-col items-start space-y-0.5">
                <span className="text-[11px] font-medium text-indigo-400 px-1">
                  {m.senderName}
                </span>
                {m.audioData ? (
                  <VoiceNoteBubble
                    audioData={m.audioData}
                    duration={m.duration || 1}
                    onInteract={resetAutoCloseTimer}
                  />
                ) : (
                  <p className="inline-block max-w-[85%] bg-zinc-950 border border-zinc-800 rounded-2xl rounded-tl-sm px-3 py-1.5 text-zinc-200 break-words">
                    {m.text}
                  </p>
                )}
              </div>
            )
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Typing Indicator */}
        {typingUser && (
          <div className="px-3 pb-1 text-[11px] text-zinc-400 italic shrink-0">
            {typingUser} is typing...
          </div>
        )}

        {/* Message / Voice Note Input */}
        <form
          onSubmit={handleSend}
          className="p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-zinc-800 flex gap-2 shrink-0"
        >
          {isRecording ? (
            <>
              <button
                type="button"
                onClick={cancelRecording}
                aria-label="Cancel recording"
                className="p-2.5 bg-zinc-800 hover:bg-zinc-700 text-red-400 rounded-xl transition shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <div className="flex-1 flex items-center gap-2 bg-zinc-950 border border-red-500/40 rounded-xl px-3 py-2 text-sm text-red-300">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                <span className="tabular-nums">
                  Recording 0:{recordSeconds.toString().padStart(2, '0')}
                </span>
              </div>
              <button
                type="button"
                onClick={sendRecording}
                aria-label="Send voice note"
                className="p-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-xl transition shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <input
                type="text"
                value={input}
                onFocus={resetAutoCloseTimer}
                onChange={(e) => handleInputChange(e.target.value)}
                placeholder="Say something..."
                className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-indigo-500"
              />
              {input.trim() ? (
                <button
                  type="submit"
                  aria-label="Send message"
                  className="p-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-xl transition shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startRecording}
                  aria-label="Record voice note"
                  className="p-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-xl transition shrink-0"
                >
                  <Mic className="w-4 h-4" />
                </button>
              )}
            </>
          )}
        </form>
      </aside>
    </div>
  );
}

export default function RoomPage() {
  return (
    <Suspense fallback={<RoomSkeleton />}>
      <RoomContent />
    </Suspense>
  );
}