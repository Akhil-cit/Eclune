import { clamp } from './effects';

export interface Position {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutOptions {
  activeIndex?: number;
  padding?: number;
  marginTop?: number;
  marginBottom?: number;
  minDistance?: number;
  maxDistance?: number;
  iterations?: number;
  seed?: number;
  fontFamily?: string;
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // ~2.399963 rad

function createSeededRandom(seed: number): () => number {
  let state = (seed | 0) || 1337;
  return () => {
    state = (state * 1664525 + 1013904223) | 0;
    return ((state >>> 0) % 100000) / 100000;
  };
}

function hashWords(words: string[]): number {
  let hash = 2166136261;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    for (let j = 0; j < w.length; j++) {
      hash ^= w.charCodeAt(j);
      hash = Math.imul(hash, 16777619);
    }
  }
  return hash;
}

/**
 * Calculates non-overlapping spatial constellation positions for a phrase of words.
 * Uses golden-angle initial distribution followed by force-directed relaxation.
 */
export function calculateLayout(
  words: string[],
  canvasWidth: number,
  canvasHeight: number,
  measureCtx?: CanvasRenderingContext2D | null,
  options: LayoutOptions = {}
): Position[] {
  const count = words.length;
  if (count === 0) return [];

  const width = Math.max(320, canvasWidth);
  const height = Math.max(240, canvasHeight);
  const centerX = width * 0.5;
  const centerY = height * 0.5;

  const activeIndex =
    options.activeIndex !== undefined && options.activeIndex >= 0 && options.activeIndex < count
      ? options.activeIndex
      : Math.floor(count / 2);

  const paddingX = options.padding ?? Math.max(88, width * 0.075);
  const marginTop = options.marginTop ?? Math.max(122, height * 0.145);
  const marginBottom = options.marginBottom ?? Math.max(132, height * 0.155);
  const usableW = Math.max(220, width - paddingX * 2);
  const usableH = Math.max(180, height - marginTop - marginBottom);
  const scaleFactor = Math.max(0.72, Math.min(1.28, Math.min(width, height) / 680));
  const minDist = options.minDistance
    ? options.minDistance * Math.max(0.68, Math.min(1.25, scaleFactor))
    : clamp(Math.min(usableW, usableH) * 0.24, 96, 210);
  const maxDistX = usableW * 0.42;
  const maxDistY = usableH * 0.41;
  const maxDist = options.maxDistance
    ? Math.max(options.maxDistance * Math.max(0.72, scaleFactor), Math.min(maxDistX, maxDistY * 1.4))
    : Math.max(minDist + 70, Math.min(maxDistX, maxDistY * 1.45));
  const iterations = options.iterations ?? 70;
  const fontFamily =
    options.fontFamily ??
    'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans Tamil", "Nirmala UI", "Latha", sans-serif';

  const rand = createSeededRandom(options.seed ?? hashWords(words));

  // Scale active font size smoothly up on fullscreen displays while staying compact for long words
  const longestWord = words.reduce((max, w) => Math.max(max, w.length), 0);
  const baseActiveFont = Math.round(clamp(36 * scaleFactor, 26, 46));
  const activeFontSize =
    longestWord > 14 ? Math.max(24, Math.round(baseActiveFont * 0.78)) : baseActiveFont;

  // Measure every word using active-aware sizing so advancing active word never overlaps neighbors
  const boxes: { width: number; height: number }[] = new Array(count);
  if (measureCtx) {
    measureCtx.save();
  }
  for (let i = 0; i < count; i++) {
    const isActive = i === activeIndex;
    const measureFontSize = isActive
      ? activeFontSize
      : Math.max(20, Math.round(activeFontSize * 0.72));
    let textWidth = words[i].length * measureFontSize * 0.62;
    if (measureCtx) {
      measureCtx.font = `600 ${measureFontSize}px ${fontFamily}`;
      textWidth = measureCtx.measureText(words[i]).width;
    }
    boxes[i] = {
      width: Math.max(42, textWidth + (isActive ? 42 : 30)),
      height: measureFontSize * 1.7 + (isActive ? 24 : 18),
    };
  }
  if (measureCtx) {
    measureCtx.restore();
  }

  // Initialize positions with golden angle distribution
  const positions: Position[] = new Array(count);
  const baseAngleOffset = rand() * Math.PI * 2;
  let spiralIndex = 0;

  for (let i = 0; i < count; i++) {
    if (i === activeIndex) {
      // Active word near center with subtle organic offset
      const jitterR = 14 * scaleFactor;
      const jitterAngle = rand() * Math.PI * 2;
      positions[i] = {
        x: centerX + Math.cos(jitterAngle) * jitterR,
        y: centerY + Math.sin(jitterAngle) * jitterR,
        width: boxes[i].width,
        height: boxes[i].height,
      };
    } else {
      const t = count > 2 ? spiralIndex / (count - 1) : 0.5;
      const angle = baseAngleOffset + spiralIndex * GOLDEN_ANGLE + (rand() - 0.5) * 0.35;
      // Elliptical spread scaled to the actual usable display area (widescreen fills width naturally)
      const radialFrac = 0.36 + 0.64 * Math.sqrt(t);
      const radiusX = clamp(maxDistX * radialFrac + (rand() - 0.5) * 38, minDist * 0.85, maxDistX);
      const radiusY = clamp(maxDistY * radialFrac + (rand() - 0.5) * 28, minDist * 0.72, maxDistY);

      positions[i] = {
        x: centerX + Math.cos(angle) * radiusX,
        y: centerY + Math.sin(angle) * radiusY,
        width: boxes[i].width,
        height: boxes[i].height,
      };
      spiralIndex++;
    }
  }

  // Force-directed relaxation
  const fx = new Float64Array(count);
  const fy = new Float64Array(count);

  for (let iter = 0; iter < iterations; iter++) {
    fx.fill(0);
    fy.fill(0);

    // 1. Repulsion between all pairs to prevent overlap
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const a = positions[i];
        const b = positions[j];

        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        const dist = Math.sqrt(distSq) || 0.01;

        const minSepX = (a.width + b.width) * 0.5 + 26;
        const minSepY = (a.height + b.height) * 0.5 + 22;

        const overlapX = minSepX - Math.abs(dx);
        const overlapY = minSepY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          // Strong box-overlap push
          const push = Math.min(overlapX, overlapY) * 0.48 + 4;
          const nx = dx / dist;
          const ny = dy / dist;
          fx[i] -= nx * push;
          fy[i] -= ny * push;
          fx[j] += nx * push;
          fy[j] += ny * push;
        } else if (dist < minDist * 1.1) {
          // Soft radial repulsion so stars maintain breathing room
          const force = ((minDist * 1.1 - dist) / (minDist * 1.1)) * 2.2;
          const nx = dx / dist;
          const ny = dy / dist;
          fx[i] -= nx * force;
          fy[i] -= ny * force;
          fx[j] += nx * force;
          fy[j] += ny * force;
        }
      }
    }

    // 2. Gentle attraction toward center & ideal constellation band
    for (let i = 0; i < count; i++) {
      const p = positions[i];
      const dx = centerX - p.x;
      const dy = centerY - p.y;
      const dist = Math.hypot(dx, dy);

      if (i === activeIndex) {
        // Keep active word anchored near center
        fx[i] += dx * 0.14;
        fy[i] += dy * 0.14;
      } else if (dist > maxDist * 1.35) {
        fx[i] += (dx / dist) * (dist - maxDist * 1.35) * 0.06;
        fy[i] += (dy / dist) * (dist - maxDist * 1.35) * 0.06;
      } else {
        // Gentle pull preserves expansive spread across fullscreen viewports
        fx[i] += dx * 0.004;
        fy[i] += dy * 0.004;
      }
    }

    // 3. Integrate & clamp inside canvas bounds
    const damping = 0.72 * (1 - iter / (iterations * 1.6));
    for (let i = 0; i < count; i++) {
      const p = positions[i];
      p.x += fx[i] * damping;
      p.y += fy[i] * damping;

      const halfW = p.width * 0.5 + paddingX;
      const topLimit = p.height * 0.5 + marginTop;
      const bottomLimit = Math.max(topLimit, height - p.height * 0.5 - marginBottom);
      p.x = clamp(p.x, halfW, Math.max(halfW, width - halfW));
      p.y = clamp(p.y, topLimit, bottomLimit);
    }
  }

  return positions;
}
