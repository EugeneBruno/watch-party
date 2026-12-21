'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Film, Users, ArrowRight } from 'lucide-react';

export default function HomePage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [roomInput, setRoomInput] = useState('');

  const handleCreateRoom = () => {
    const trimmed = name.trim();
    if (!trimmed) return alert('Enter your display name first.');
    const roomId = Math.random().toString(36).substring(2, 8);
    router.push(`/room/${roomId}?name=${encodeURIComponent(trimmed)}`);
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    const roomId = roomInput.trim();
    if (!trimmed || !roomId) return alert('Enter both your name and a room code.');
    router.push(`/room/${roomId}?name=${encodeURIComponent(trimmed)}`);
  };

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-2xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-600/20 text-indigo-400 rounded-xl">
            <Film className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">WatchParty</h1>
            <p className="text-xs text-zinc-400">PC-to-Mobile synced movie rooms</p>
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-medium text-zinc-400">Your Display Name</label>
          <input
            type="text"
            placeholder="e.g., Alex"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={20}
            className="w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3.5 py-2.5 text-sm focus:outline-none focus:border-indigo-500"
          />
        </div>

        <button
          onClick={handleCreateRoom}
          className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white font-medium py-2.5 rounded-xl transition text-sm"
        >
          <Users className="w-4 h-4" />
          Create New Room
        </button>

        <div className="flex items-center gap-3 text-xs text-zinc-500">
          <span className="h-px flex-1 bg-zinc-800" />
          OR JOIN
          <span className="h-px flex-1 bg-zinc-800" />
        </div>

        <form onSubmit={handleJoinRoom} className="flex gap-2">
          <input
            type="text"
            placeholder="Room code (e.g., a1b2c3)"
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value)}
            className="flex-1 rounded-xl bg-zinc-950 border border-zinc-800 px-3.5 py-2.5 text-sm focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            className="px-4 bg-zinc-800 hover:bg-zinc-700 rounded-xl flex items-center justify-center transition"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </main>
  );
}