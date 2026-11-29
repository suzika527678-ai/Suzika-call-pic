import React, { useId } from 'react';

interface SuzikaLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<SuzikaLogoProps['size']>, string> = {
  sm: 'w-10 h-10 rounded-xl',
  md: 'w-11 h-11 rounded-2xl',
  lg: 'w-16 h-16 rounded-2xl',
  xl: 'w-24 h-24 rounded-3xl',
};

export const SuzikaLogo: React.FC<SuzikaLogoProps> = ({
  size = 'md',
  className = '',
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const bgGradId = `suzikaLogoBg_${uid}`;
  const warmGlowId = `suzikaLogoWarm_${uid}`;
  const letterGradId = `suzikaLogoLetter_${uid}`;
  const shadowId = `suzikaLogoShadow_${uid}`;

  return (
    <div
      className={`relative shrink-0 overflow-hidden select-none flex items-center justify-center shadow-[0_0_24px_rgba(255,30,138,0.55),0_0_16px_rgba(0,210,255,0.4)] ${SIZE_CLASSES[size]} ${className}`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 512 512"
        className="w-full h-full block"
        aria-label="SUZIKA Call Pic Logo"
      >
        <defs>
          <linearGradient id={bgGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ff1e8a" />
            <stop offset="42%" stopColor="#8b4dff" />
            <stop offset="78%" stopColor="#00d2ff" />
            <stop offset="100%" stopColor="#00f5a0" />
          </linearGradient>
          <radialGradient id={warmGlowId} cx="22%" cy="18%" r="65%">
            <stop offset="0%" stopColor="#ffd166" stopOpacity="0.72" />
            <stop offset="55%" stopColor="#ff35bb" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={letterGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="70%" stopColor="#f5f3ff" />
            <stop offset="100%" stopColor="#ffe58f" />
          </linearGradient>
          <filter id={shadowId} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="8" stdDeviation="12" floodColor="#180533" floodOpacity="0.45" />
          </filter>
        </defs>
        <rect x="8" y="8" width="496" height="496" rx="124" fill={`url(#${bgGradId})`} />
        <rect x="8" y="8" width="496" height="496" rx="124" fill={`url(#${warmGlowId})`} />
        <rect
          x="16"
          y="16"
          width="480"
          height="480"
          rx="116"
          fill="none"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="10"
        />
        <path
          d="M132 140 H380 L148 372 H380"
          fill="none"
          stroke={`url(#${letterGradId})`}
          strokeWidth="72"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter={`url(#${shadowId})`}
        />
      </svg>
    </div>
  );
};
