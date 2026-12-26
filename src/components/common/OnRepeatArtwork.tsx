import React from 'react';

export const OnRepeatArtwork: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 56, className = '' }) => {
  const showLabel = size >= 96;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={className}
      aria-label="On Repeat artwork"
    >
      <defs>
        <linearGradient id="ecluneOnRepeatBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#09151A" />
          <stop offset="55%" stopColor="#0C2620" />
          <stop offset="100%" stopColor="#090A12" />
        </linearGradient>
        <linearGradient id="ecluneOnRepeatArc" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#818CF8" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="120" height="120" rx="16" fill="url(#ecluneOnRepeatBg)" />
      <circle
        cx="60"
        cy={showLabel ? 52 : 60}
        r="36"
        stroke="rgba(255,255,255,0.08)"
        strokeWidth="2"
        fill="none"
      />
      <circle
        cx="60"
        cy={showLabel ? 52 : 60}
        r="24"
        stroke="rgba(52,211,153,0.18)"
        strokeWidth="2"
        fill="none"
      />
      <path
        d={
          showLabel
            ? 'M 36 48 A 24 24 0 0 1 78 36 M 78 36 L 78 27 M 78 36 L 69 36'
            : 'M 36 56 A 24 24 0 0 1 78 44 M 78 44 L 78 35 M 78 44 L 69 44'
        }
        stroke="url(#ecluneOnRepeatArc)"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <path
        d={
          showLabel
            ? 'M 84 56 A 24 24 0 0 1 42 68 M 42 68 L 42 77 M 42 68 L 51 68'
            : 'M 84 64 A 24 24 0 0 1 42 76 M 42 76 L 42 85 M 42 76 L 51 76'
        }
        stroke="#FFFFFF"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      {showLabel ? (
        <text
          x="60"
          y="102"
          fill="rgba(255,255,255,0.88)"
          fontSize="11"
          fontWeight="700"
          letterSpacing="2.4"
          textAnchor="middle"
        >
          ON REPEAT
        </text>
      ) : null}
    </svg>
  );
};
