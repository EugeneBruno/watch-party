'use client';

export default function RoomSkeleton() {
  return (
    <div className="relative h-dvh bg-zinc-950 text-zinc-100 flex flex-col lg:flex-row overflow-hidden">
      {/* Video Stage Skeleton */}
      <section className="w-full lg:w-[75%] lg:h-full bg-black flex flex-col border-b lg:border-b-0 lg:border-r border-zinc-800 shrink-0">
        {/* Top Bar Skeleton */}
        <header className="flex items-center justify-between px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] bg-zinc-900/80 border-b border-zinc-800 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded bg-zinc-800 animate-pulse" />
            <div className="w-24 h-5 rounded-md bg-zinc-800 animate-pulse" />
          </div>
          <div className="w-32 h-7 rounded-lg bg-zinc-800/80 animate-pulse" />
          <div className="flex items-center gap-2">
            <div className="hidden sm:block w-10 h-4 rounded bg-zinc-800 animate-pulse" />
            <div className="w-16 h-7 rounded-lg bg-zinc-800 animate-pulse" />
          </div>
        </header>

        {/* Video Container Skeleton */}
        <div className="flex-1 flex flex-col min-h-0">
          {/* Fake URL bar */}
          <div className="flex items-center gap-2 px-3 py-2 bg-zinc-900/90 border-b border-zinc-800 shrink-0">
            <div className="flex-1 h-7 rounded-lg bg-zinc-800/70 animate-pulse" />
            <div className="w-14 h-7 rounded-lg bg-indigo-500/20 animate-pulse" />
          </div>

          {/* Pulsing Video Stage */}
          <div className="relative w-full aspect-video lg:aspect-auto lg:flex-1 bg-zinc-900/40 animate-pulse flex items-center justify-center">
            <div className="flex flex-col items-center gap-3">
              <div className="w-14 h-14 rounded-full bg-zinc-800/80" />
              <div className="w-36 h-3 rounded-full bg-zinc-800/80" />
            </div>
          </div>
        </div>

        {/* Reaction Bar Skeleton */}
        <div className="flex items-center justify-center gap-4 py-2.5 bg-zinc-900/70 border-t border-zinc-800 shrink-0">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="w-6 h-6 rounded-full bg-zinc-800/70 animate-pulse" />
          ))}
        </div>
      </section>

      {/* Chat Sidebar Skeleton */}
      <aside className="flex-1 lg:w-[25%] flex flex-col bg-zinc-900 min-h-0">
        {/* Participants Strip */}
        <div className="px-3 py-2.5 border-b border-zinc-800 flex items-center gap-2 shrink-0">
          <div className="w-16 h-6 rounded-full bg-zinc-800 animate-pulse" />
          <div className="w-20 h-6 rounded-full bg-zinc-800/70 animate-pulse" />
        </div>

        {/* Chat Messages Skeleton */}
        <div className="flex-1 p-3 space-y-4 overflow-hidden min-h-0">
          <div className="space-y-1.5">
            <div className="w-12 h-2.5 rounded bg-zinc-800 animate-pulse" />
            <div className="w-40 h-8 rounded-2xl rounded-tl-sm bg-zinc-800/70 animate-pulse" />
          </div>
          <div className="space-y-1.5">
            <div className="w-16 h-2.5 rounded bg-zinc-800 animate-pulse" />
            <div className="w-52 h-8 rounded-2xl rounded-tl-sm bg-zinc-800/70 animate-pulse" />
          </div>
          <div className="flex justify-center py-1">
            <div className="w-28 h-2.5 rounded bg-zinc-800/50 animate-pulse" />
          </div>
          <div className="space-y-1.5">
            <div className="w-14 h-2.5 rounded bg-zinc-800 animate-pulse" />
            <div className="w-36 h-8 rounded-2xl rounded-tl-sm bg-zinc-800/70 animate-pulse" />
          </div>
        </div>

        {/* Input Skeleton */}
        <div className="p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-zinc-800 flex gap-2 shrink-0">
          <div className="flex-1 h-10 rounded-xl bg-zinc-800/70 animate-pulse" />
          <div className="w-10 h-10 rounded-xl bg-indigo-500/20 animate-pulse shrink-0" />
        </div>
      </aside>
    </div>
  );
}