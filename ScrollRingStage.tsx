import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowDown, Gem, MoveHorizontal } from 'lucide-react';
import { HERO_RING_POSTER } from '../data/jewelleryCatalog';

interface ScrollRingStageProps {
  totalEntries: number;
  drawDate: string;
  onJumpToRegister: () => void;
}

export default function ScrollRingStage({
  totalEntries,
  drawDate,
  onJumpToRegister,
}: ScrollRingStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const badgeRef = useRef<HTMLDivElement | null>(null);

  const [scrollProgress, setScrollProgress] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [dragTilt, setDragTilt] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const dragStartRef = useRef<{
    pointerX: number;
    startOffsetX: number;
    lastPointerX: number;
    minX: number;
    maxX: number;
  } | null>(null);

  // Track scroll progress within the 185vh stage
  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const handleScroll = () => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const scrollable = Math.max(1, el.offsetHeight - window.innerHeight);
      const raw = Math.min(1, Math.max(0, -rect.top / scrollable));
      setScrollProgress(raw);
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, []);

  const handleBadgeHover = () => {
    if (isDragging) return;
    const el = badgeRef.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate(
      [
        { transform: 'rotate(0deg)' },
        { transform: 'rotate(-6deg)' },
        { transform: 'rotate(4deg)' },
        { transform: 'rotate(-2deg)' },
        { transform: 'rotate(0deg)' },
      ],
      { duration: 1200, easing: 'ease-out', composite: 'add' }
    );
  };

  const handleBadgePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const cardWidth = badgeRef.current?.offsetWidth || 224;
    const vw = window.innerWidth;
    // Right-anchored default has ~32-56px right margin; allow sliding all the way to left edge
    const minX = -(vw - cardWidth - 40);
    const maxX = 24;

    dragStartRef.current = {
      pointerX: e.clientX,
      startOffsetX: dragX,
      lastPointerX: e.clientX,
      minX: Math.min(minX, 0),
      maxX,
    };
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleBadgePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStartRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.pointerX;
    const nextX = Math.min(drag.maxX, Math.max(drag.minX, drag.startOffsetX + dx));
    const velocity = e.clientX - drag.lastPointerX;
    drag.lastPointerX = e.clientX;
    setDragX(nextX);
    setDragTilt(Math.max(-14, Math.min(14, velocity * 0.65)));
  };

  const handleBadgePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    dragStartRef.current = null;
    setIsDragging(false);
    setDragTilt(0);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const formattedDrawDate = (() => {
    try {
      return new Date(drawDate).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return drawDate;
    }
  })();

  // Derived scroll choreography transforms (compositor-only)
  const wordmarkTranslateY = scrollProgress * 10;
  const wordmarkOpacity = Math.max(0.2, 1 - scrollProgress * 0.72);
  const frameTranslateY = 30 - scrollProgress * 92;
  const frameScale = 0.94 + scrollProgress * 0.08;
  const badgeTranslateY = -scrollProgress * 55;
  const badgeOpacity = Math.max(0, 1 - scrollProgress * 1.35);
  const cueOpacity = scrollProgress > 0.52 ? Math.min(1, (scrollProgress - 0.52) / 0.25) : 0;

  return (
    <section
      ref={containerRef}
      aria-label="Vivah Utsav Solitaire Diamond Ring Showcase"
      className="relative h-[185vh] bg-gradient-to-b from-[#061d14] via-[#0b2f20] to-[#11402c] text-[#fbf8f3]"
    >
      <div className="sticky top-0 h-screen w-full overflow-hidden flex flex-col justify-between pt-20 pb-6 px-4 sm:px-8 lg:px-14">
        {/* Royal Shimmering "Vivah Utsav" Crown + Bold Brand Wordmark ABOVE the ring image at rest (z-10) */}
        <div
          aria-hidden="true"
          style={{
            transform: `translate3d(0, ${wordmarkTranslateY}px, 0)`,
            opacity: wordmarkOpacity,
          }}
          className="pointer-events-none select-none absolute inset-x-0 top-[68px] sm:top-[74px] flex flex-col items-center px-4 z-10 transition-opacity duration-150"
        >
          {/* Shimmering Royal Calligraphic "Vivah Utsav" above BABU JAGDISH JEWELLERS */}
          <div className="flex items-center justify-center gap-3 sm:gap-5 mb-0.5 sm:mb-1">
            <span className="inline-block w-8 sm:w-16 h-[1px] bg-gradient-to-r from-transparent via-[#e5c579]/75 to-[#fff3cc]" />
            <span className="vivah-glint text-[#fff3cc] text-xs sm:text-sm leading-none">✦</span>
            <span className="font-royal-script vivah-shine-text text-4xl sm:text-6xl leading-[1.15] px-3 py-0.5 tracking-wide">
              Vivah Utsav
            </span>
            <span
              className="vivah-glint text-[#fff3cc] text-xs sm:text-sm leading-none"
              style={{ animationDelay: '1.1s' }}
            >
              ✦
            </span>
            <span className="inline-block w-8 sm:w-16 h-[1px] bg-gradient-to-l from-transparent via-[#e5c579]/75 to-[#fff3cc]" />
          </div>

          <svg
            viewBox="0 0 1440 132"
            preserveAspectRatio="xMidYMid meet"
            className="w-full max-w-[1380px] h-auto overflow-visible"
          >
            <defs>
              <linearGradient id="bjjWordmarkGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fbf8f3" stopOpacity="0.98" />
                <stop offset="65%" stopColor="#e5c579" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#c89d47" stopOpacity="0.52" />
              </linearGradient>
            </defs>
            <text
              x="720"
              y="102"
              textAnchor="middle"
              fill="url(#bjjWordmarkGrad)"
              style={{
                fontFamily: '"Cormorant Garamond", Georgia, serif',
                fontWeight: 700,
                fontSize: '104px',
                letterSpacing: '0.02em',
              }}
            >
              BABU JAGDISH JEWELLERS
            </text>
          </svg>
        </div>

        {/* Hanging Golden Privilege Lanyard Card — Full-screen horizontal drag enabled */}
        <div
          style={{
            transform: `translate3d(${dragX}px, ${badgeTranslateY}px, 0)`,
            opacity: badgeOpacity,
            transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className="absolute right-4 sm:right-8 lg:right-14 top-0 z-30 pointer-events-none"
        >
          <div
            ref={badgeRef}
            onPointerEnter={handleBadgeHover}
            onPointerDown={handleBadgePointerDown}
            onPointerMove={handleBadgePointerMove}
            onPointerUp={handleBadgePointerEnd}
            onPointerCancel={handleBadgePointerEnd}
            style={{
              transform: isDragging ? `rotate(${dragTilt}deg)` : undefined,
            }}
            className={`${
              isDragging ? '' : 'lanyard-sway'
            } pointer-events-auto touch-none select-none cursor-grab active:cursor-grabbing flex flex-col items-center`}
          >
            {/* Woven Emerald & Gold Strap */}
            <div className="w-6 sm:w-7 h-20 sm:h-24 bg-gradient-to-b from-[#061d14] via-[#1a5a40] to-[#c89d47] border-x border-[#e5c579]/40 shadow-md" />
            {/* Swivel Clasp */}
            <div className="w-4 h-3 rounded-sm bg-gradient-to-b from-[#f4e2b3] to-[#9b7628] border border-[#061d14]/40 -mt-0.5" />
            {/* Privilege Card */}
            <div className="w-44 sm:w-56 bg-[#fbf8f3] text-[#0d1511] rounded-md shadow-[0_20px_45px_rgba(0,0,0,0.42)] border border-[#e5c579]/70 p-3 sm:p-4 -mt-1">
              <div className="flex items-start justify-between border-b border-[#0d1511]/15 pb-2">
                <div>
                  <p className="font-display text-lg sm:text-xl font-bold leading-none tracking-tight text-[#0b2f20]">
                    PRIVILEGE
                    <br />
                    PASS
                  </p>
                </div>
                <span className="font-mono-num text-[11px] font-semibold text-[#8c671c]">2027</span>
              </div>
              <p className="mt-2 text-[10px] font-semibold tracking-wider text-[#1a5a40]">
                DIAMOND RING LUCKY DRAW
              </p>
              <div className="mt-2 aspect-[4/3] w-full overflow-hidden rounded bg-[#0b2f20]">
                <img
                  src={HERO_RING_POSTER}
                  alt="Solitaire Diamond Ring Grand Prize"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="h-full w-full object-cover object-[50%_46%] pointer-events-none"
                />
              </div>
              <div className="mt-2 space-y-1 text-[10px]">
                <div className="flex justify-between border-b border-dotted border-[#0d1511]/30 pb-1">
                  <span className="text-[#4a5750]">PRIZE</span>
                  <span className="font-semibold text-[#0d1511]">SOLITAIRE RING</span>
                </div>
                <div className="flex justify-between border-b border-dotted border-[#0d1511]/30 pb-1">
                  <span className="text-[#4a5750]">ENTRY</span>
                  <span className="font-semibold text-[#0d1511]">1 PER PERSON</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#4a5750]">DRAW DATE</span>
                  <span className="font-mono-num font-semibold text-[#0d1511]">
                    {formattedDrawDate}
                  </span>
                </div>
              </div>
              <div className="mt-2 pt-1.5 border-t border-[#0d1511]/10 flex items-center justify-center gap-1.5 text-[10px] font-medium text-[#8c671c]">
                <MoveHorizontal className="w-3 h-3" />
                <span>Slide left / right</span>
              </div>
            </div>
          </div>
        </div>

        {/* Center Showcase Frame: Starts lower below the wordmark, glides UP over the wordmark on scroll (z-20 > z-10) */}
        <div className="relative z-20 flex-1 flex items-center justify-center my-auto pt-20 sm:pt-24">
          <div
            style={{
              transform: `translate3d(0, ${frameTranslateY}px, 0) scale(${frameScale})`,
            }}
            className="relative w-full max-w-4xl rounded-xl overflow-hidden border border-[#e5c579]/40 bg-[#061d14] shadow-[0_32px_90px_rgba(0,0,0,0.68)] transition-transform duration-100 ease-out"
          >
            {/* Unobstructed Solitaire Diamond Ring Stage */}
            <div className="relative w-full h-[205px] sm:h-[min(39vh,360px)] overflow-hidden bg-[#061d14]">
              <img
                src={HERO_RING_POSTER}
                alt="Babu Jagdish Jewellers Vivah Utsav Diamond Ring"
                referrerPolicy="no-referrer"
                style={{ transform: `scale(${1 + scrollProgress * 0.08})` }}
                className="h-full w-full object-cover object-[50%_46%] transition-transform duration-100 ease-out"
              />

              {/* Subtle top-edge & side vignette without covering the diamond */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,transparent_45%,rgba(6,29,20,0.45)_100%)]"
              />

              {/* Subtle glass sheen */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,rgba(255,255,255,0.08)_0%,rgba(255,255,255,0)_42%)]"
              />

              {/* Scroll Reveal Banner when dived deep into the ring */}
              {cueOpacity > 0.05 && (
                <div
                  style={{ opacity: cueOpacity }}
                  className="pointer-events-none absolute top-4 left-4 sm:top-5 sm:left-5 z-20 bg-[#061d14]/85 border border-[#e5c579]/45 rounded-lg px-3.5 py-2 backdrop-blur-sm"
                >
                  <p className="text-xs font-medium text-[#e5c579]">
                    Diamond Ring Milegi · Single Entry Ticket Ready Below
                  </p>
                </div>
              )}
            </div>

            {/* Dedicated Editorial Strip Below the Ring Photo — Keeps the Ring 100% Clear */}
            <div className="bg-[#061d14]/95 border-t border-[#e5c579]/25 px-5 py-4 sm:px-7 sm:py-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="max-w-xl">
                <p className="text-xs sm:text-sm text-[#e5c579] tracking-wide font-medium">
                  Babu Jagdish Jewellers · Vivah Utsav Offer · {totalEntries} Verified Entries
                </p>
                <h1 className="mt-1 font-display text-2xl sm:text-4xl font-semibold text-[#fbf8f3] leading-[1.08] text-balance">
                  Win a Certified Solitaire Diamond Ring
                </h1>
                <p className="mt-1.5 text-xs sm:text-sm text-[#cfeee0]/85 max-w-lg leading-relaxed">
                  Scroll to inspect the solitaire ring or register once below for your official
                  Vivah Utsav Draw Ticket.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={onJumpToRegister}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#061d14] bg-gradient-to-r from-[#e5c579] to-[#c89d47] hover:from-[#f0d693] hover:to-[#d7ab52] rounded-lg shadow-lg transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Gem className="w-4 h-4" />
                  <span>Claim Diamond Ring Entry</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Scroll Hint (inspired by reference §6) */}
        <div className="relative z-30 flex items-center justify-between text-xs text-[#cfeee0]/80 max-w-6xl w-full mx-auto">
          <div className="flex items-center gap-3">
            <span className="relative w-[1.5px] h-6 bg-[#fbf8f3]/30 overflow-hidden inline-block">
              <span className="scroll-drip-bead absolute left-0 top-0 w-full h-2.5 bg-[#e5c579]" />
            </span>
            <span className="tracking-widest uppercase text-[11px] font-medium">
              Scroll into registration
            </span>
          </div>
          <button
            type="button"
            onClick={onJumpToRegister}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#e5c579] hover:text-[#fbf8f3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Jump to Registration Form</span>
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
