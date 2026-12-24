'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { Send, Users, Copy, Check, Film, Crown, PlaySquare, MonitorUp } from 'lucide-react';
import YouTubePlayer from '@/components/YouTubePlayer';
import ScreenSharePlayer from '@/components/ScreenSharePlayer';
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
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initialVideoId, setInitialVideoId] = useState<string | null>(null);
  const [mySocketId, setMySocketId] = useState<string>('');
  const [mode, setMode] = useState<'youtube' | 'screen'>('youtube');
  const [displayName, setDisplayName] = useState(userName);
  const [nameDraft, setNameDraft] = useState('');

  const chatEndRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!displayName) return;

    const socket = getSocket();
    socket.connect();

    socket.emit('join_room', { roomId, userName: displayName }, (res: any) => {
      if (res?.error) {
        setError(res.error);
        return;
      }
      if (res?.room) {
        setUsers(res.room.users);
        setInitialVideoId(res.room.videoId || null);
        setMode(res.room.mode || 'youtube');
        setMySocketId(socket.id || '');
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
  }, [messages]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const socket = getSocket();
    socket.emit('send_message', { roomId, text: input });
    socket.emit('typing', { roomId, isTyping: false });
    setInput('');
  };

  const handleInputChange = (val: string) => {
    setInput(val);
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
    <div className="h-dvh bg-zinc-950 text-zinc-100 flex flex-col lg:flex-row overflow-hidden">
      {/* VIDEO STAGE: Full 16:9 on mobile/narrow, 75% width on desktop */}
      <section className="relative w-full lg:w-[75%] lg:h-full bg-black flex flex-col border-b lg:border-b-0 lg:border-r border-zinc-800 shrink-0">
        {/* Top Bar */}
        <header className="flex items-center justify-between px-4 py-2.5 bg-zinc-900/80 border-b border-zinc-800 z-10 shrink-0">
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

        {/* Video Container: Forced 16:9 on mobile, fills space on desktop */}
        <div className="relative w-full aspect-video lg:aspect-auto lg:flex-1 min-h-0 bg-black">
          {mode === 'youtube' ? (
            <YouTubePlayer
              roomId={roomId}
              isHost={isHost}
              initialVideoId={initialVideoId}
            />
          ) : (
            <ScreenSharePlayer
              roomId={roomId}
              isHost={isHost}
              users={users}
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
        </div>

        {/* Quick Reaction Bar */}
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
      </section>

      {/* CHAT SIDEBAR: Remaining height on mobile, 25% width on desktop */}
      <aside className="flex-1 lg:w-[25%] flex flex-col bg-zinc-900 min-h-0">
        {/* Participants Strip */}
        <div className="px-3 py-2 border-b border-zinc-800 flex items-center gap-2 overflow-x-auto shrink-0">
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

        {/* Messages List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-sm min-h-0">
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
                <p className="inline-block max-w-[85%] bg-zinc-950 border border-zinc-800 rounded-2xl rounded-tl-sm px-3 py-1.5 text-zinc-200 break-words">
                  {m.text}
                </p>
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

        {/* Message Input */}
        <form onSubmit={handleSend} className="p-2.5 border-t border-zinc-800 flex gap-2 shrink-0">
          <input
            type="text"
            value={input}
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder="Say something..."
            className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            className="p-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-xl transition shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </aside>
    </div>
  );
}

export default function RoomPage() {
  return (
    <Suspense
      fallback={
        <div className="h-dvh bg-zinc-950 text-zinc-400 flex items-center justify-center text-sm">
          Loading room...
        </div>
      }
    >
      <RoomContent />
    </Suspense>
  );
}