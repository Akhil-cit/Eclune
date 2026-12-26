import { useEffect, useState } from 'react';

export type MoonLoaderSize = 'inline' | 'section' | 'page' | 'startup' | 'sm' | 'md' | 'lg';

export interface EcluneMoonLoaderProps {
  /** Whether data is currently loading. When it flips false, morphs smoothly into the Eclune crescent logo. */
  loading?: boolean;
  /** Semantic responsive variant */
  size?: MoonLoaderSize;
  /** Optional concise label shown below the moon */
  label?: string;
  /** Optional callback fired once completion settle finishes */
  onSettled?: () => void;
  className?: string;
}

const SIZE_PX: Record<MoonLoaderSize, number> = {
  inline: 20,
  sm: 24,
  section: 40,
  md: 56,
  page: 72,
  lg: 76,
  startup: 112,
};

/** Exact official Android Eclune crescent path (source bounding box centered around 68,60, radius 32) */
export const ECLUNE_CRESCENT_PATH =
  'M68,28C50.3269,28 36,42.3269 36,60C36,77.6731 50.3269,92 68,92C75.5,92 82.4,89.4 87.8,85C75.2,84.2 65.2,73.7 65.2,60C65.2,46.3 75.2,35.8 87.8,35C82.4,30.6 75.5,28 68,28Z';

/**
 * Generates an SVG path for the illuminated portion of a moon at phase p in [0, 1].
 * 0.0 = new moon, 0.25 = first quarter (right half), 0.5 = full, 0.75 = last quarter (left half), 1.0 = new.
 * Uses r = 46 inside viewBox 0 0 100 100 so the visible moon fills 92% of the frame.
 */
function buildMoonPhasePath(phase: number, cx = 50, cy = 50, r = 46): string {
  const p = ((phase % 1) + 1) % 1;
  const topY = cy - r;
  const botY = cy + r;

  if (p < 0.004 || p > 0.996) return '';
  if (Math.abs(p - 0.5) < 0.004) {
    return `M ${cx} ${topY} A ${r} ${r} 0 1 1 ${cx} ${botY} A ${r} ${r} 0 1 1 ${cx} ${topY} Z`;
  }

  const rx = Math.max(0.01, Math.abs(Math.cos(p * Math.PI * 2)) * r);
  if (p < 0.5) {
    const sweepInner = p < 0.25 ? 0 : 1;
    return `M ${cx} ${topY} A ${r} ${r} 0 0 1 ${cx} ${botY} A ${rx} ${r} 0 0 ${sweepInner} ${cx} ${topY} Z`;
  }
  const sweepInner = p < 0.75 ? 0 : 1;
  return `M ${cx} ${topY} A ${r} ${r} 0 0 0 ${cx} ${botY} A ${rx} ${r} 0 0 ${sweepInner} ${cx} ${topY} Z`;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const CYCLE_MS = 3400;

export function EcluneMoonLoader({
  loading = true,
  size = 'page',
  label,
  onSettled,
  className = '',
}: EcluneMoonLoaderProps) {
  const px = SIZE_PX[size];
  const isInline = size === 'inline';
  const [phase, setPhase] = useState(0.16);
  const [reduced, setReduced] = useState(() => prefersReducedMotion());
  const [settleProgress, setSettleProgress] = useState(loading ? 0 : 1);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (reduced) {
      if (!loading) {
        setSettleProgress(1);
        const t = setTimeout(() => onSettled?.(), 180);
        return () => clearTimeout(t);
      }
      setSettleProgress(0);
      return;
    }

    let raf = 0;
    let startTs = performance.now();

    if (loading) {
      setSettleProgress(0);
      const tick = (now: number) => {
        const elapsed = now - startTs;
        setPhase((0.16 + (elapsed % CYCLE_MS) / CYCLE_MS) % 1);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(raf);
    }

    startTs = performance.now();
    const duration = 360;
    const tickSettle = (now: number) => {
      const t = Math.min(1, (now - startTs) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setSettleProgress(eased);
      if (t < 1) {
        raf = requestAnimationFrame(tickSettle);
      } else {
        onSettled?.();
      }
    };
    raf = requestAnimationFrame(tickSettle);
    return () => cancelAnimationFrame(raf);
  }, [loading, reduced, onSettled]);

  const phasePath = buildMoonPhasePath(phase);
  const phaseOpacity = reduced ? 0 : Math.max(0, 1 - settleProgress * 1.2);
  const crescentOpacity = reduced ? (loading ? 0.55 : 1) : Math.min(1, settleProgress * 1.15);

  // Exact mapping of Android crescent path (center ~62,60, r=32) to center (50,50), r=46
  const scale = 46 / 32;
  const tx = 50 - 62 * scale;
  const ty = 50 - 60 * scale;

  return (
    <div
      className={`inline-flex ${isInline ? 'flex-row gap-2' : 'flex-col gap-3.5'} items-center justify-center select-none ${className}`}
      role="status"
      aria-live="polite"
      aria-label={label || (loading ? 'Loading' : 'Loaded')}
    >
      <svg
        width={px}
        height={px}
        viewBox="0 0 100 100"
        fill="none"
        className={`shrink-0 ${reduced && loading ? 'animate-pulse' : ''}`}
      >
        <circle
          cx="50"
          cy="50"
          r="46"
          fill="#15151b"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth={isInline ? '3' : '1.5'}
          opacity={Math.max(0.15, 1 - settleProgress * 0.85)}
        />
        {phasePath && phaseOpacity > 0.01 && (
          <path d={phasePath} fill="#F4F4F6" opacity={phaseOpacity} />
        )}
        {crescentOpacity > 0.01 && (
          <g transform={`translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale.toFixed(4)})`} opacity={crescentOpacity}>
            <path d={ECLUNE_CRESCENT_PATH} fill="#FFFFFF" />
          </g>
        )}
      </svg>
      {label && (
        <span className={`${isInline ? 'text-xs' : 'text-xs tracking-wide'} text-white/55`}>{label}</span>
      )}
    </div>
  );
}

export default EcluneMoonLoader;
