import React, { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';

interface AutoScrollSentinelProps {
  hasMore: boolean;
  onLoadMore: () => void;
  label?: string;
  remainingCount?: number;
  rootMargin?: string;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  className?: string;
}

export const AutoScrollSentinel: React.FC<AutoScrollSentinelProps> = ({
  hasMore,
  onLoadMore,
  label = 'আরও অটোমেটিক লোড হচ্ছে...',
  remainingCount,
  rootMargin = '900px 0px',
  scrollContainerRef,
  className = '',
}) => {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  useEffect(() => {
    if (!hasMore) return;
    const el = sentinelRef.current;
    if (!el) return;

    const rootEl = scrollContainerRef?.current ?? null;
    let scheduled = false;

    const triggerLoad = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        onLoadMoreRef.current();
      });
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            triggerLoad();
          }
        },
        { root: rootEl, rootMargin, threshold: 0.01 }
      );
      observer.observe(el);
    }

    const handleScrollCheck = () => {
      const rect = el.getBoundingClientRect();
      if (rootEl) {
        const rootRect = rootEl.getBoundingClientRect();
        if (rect.top <= rootRect.bottom + 360) {
          triggerLoad();
        }
      } else if (rect.top <= window.innerHeight + 900) {
        triggerLoad();
      }
    };

    const scrollTarget: HTMLElement | Window = rootEl || window;
    scrollTarget.addEventListener('scroll', handleScrollCheck, { passive: true });
    // Also check immediately in case viewport is already near or past sentinel
    const initialTimer = window.setTimeout(handleScrollCheck, 80);

    return () => {
      window.clearTimeout(initialTimer);
      if (observer) observer.disconnect();
      scrollTarget.removeEventListener('scroll', handleScrollCheck);
    };
  }, [hasMore, rootMargin, scrollContainerRef, remainingCount]);

  if (!hasMore) return null;

  return (
    <div
      ref={sentinelRef}
      aria-live="polite"
      className={`w-full py-4 flex items-center justify-center gap-2 text-xs text-[#9da4b8] ${className}`}
    >
      <Loader2 className="w-4 h-4 animate-spin text-[#ff35bb]" />
      <span>{label}</span>
      {typeof remainingCount === 'number' && remainingCount > 0 && (
        <span className="px-2 py-0.5 rounded-full bg-[#161a2b] border border-[#252a3d] text-[10px] font-mono-numbers text-[#00d2ff]">
          +{remainingCount.toLocaleString()} বাকি
        </span>
      )}
    </div>
  );
};
