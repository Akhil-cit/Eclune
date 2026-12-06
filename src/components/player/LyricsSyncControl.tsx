import { RotateCcw } from 'lucide-react';
import {
  MAX_LYRICS_OFFSET_MS,
  MIN_LYRICS_OFFSET_MS,
} from '@/services/lyrics/cache';
import { usePlayerStore } from '@/stores/playerStore';

interface LyricsSyncControlProps {
  compact?: boolean;
  className?: string;
}

export function LyricsSyncControl({
  compact = false,
  className = '',
}: LyricsSyncControlProps) {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const lyricsOffsetMs = usePlayerStore((s) => s.lyricsOffsetMs);
  const setLyricsOffset = usePlayerStore((s) => s.setLyricsOffset);

  if (!currentTrack || !lyrics || lyrics.isSynced === false) {
    return null;
  }

  const offsetSeconds = (lyricsOffsetMs / 1000).toFixed(1);
  const btnClass =
    'min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-2.5 py-1.5 md:px-2 md:py-0.5 rounded-lg md:rounded bg-white/[0.08] hover:bg-white/15 active:bg-white/20 text-white/85 text-xs md:text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-35';

  return (
    <div
      data-testid="lyrics-sync-control"
      className={`flex flex-wrap items-center justify-between gap-2 text-xs md:text-[11px] text-white/70 ${className}`}
    >
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-white/55">Sync:</span>
        <strong className="text-white tabular-nums min-w-[3.4rem]">
          {lyricsOffsetMs >= 0 ? '+' : ''}
          {offsetSeconds}s
        </strong>
      </div>

      {!compact && (
        <input
          type="range"
          min={MIN_LYRICS_OFFSET_MS}
          max={MAX_LYRICS_OFFSET_MS}
          step={100}
          value={lyricsOffsetMs}
          aria-label="Lyric timing offset"
          onChange={(e) => setLyricsOffset(Number(e.target.value))}
          className="flex-1 min-w-[96px] max-w-[180px] h-2 accent-white cursor-pointer"
        />
      )}

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={lyricsOffsetMs <= MIN_LYRICS_OFFSET_MS}
          onClick={() => setLyricsOffset(lyricsOffsetMs - 100)}
          aria-label="Delay lyrics by 0.1 seconds"
          className={btnClass}
        >
          -0.1s
        </button>
        <button
          type="button"
          disabled={lyricsOffsetMs >= MAX_LYRICS_OFFSET_MS}
          onClick={() => setLyricsOffset(lyricsOffsetMs + 100)}
          aria-label="Advance lyrics by 0.1 seconds"
          className={btnClass}
        >
          +0.1s
        </button>
        {lyricsOffsetMs !== 0 && (
          <button
            type="button"
            onClick={() => setLyricsOffset(0)}
            aria-label="Reset lyric offset"
            title="Reset offset"
            className={btnClass}
          >
            <span className="inline-flex items-center gap-1">
              <RotateCcw className="w-3 h-3" />
              Reset
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

export default LyricsSyncControl;
