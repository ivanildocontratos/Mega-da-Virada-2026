import { useState } from 'react';

const EMBLEM_SRC = '/src/assets/images/bolao_brand_emblem_1798671664452.jpg';

interface BrandMarkProps {
  inverted?: boolean;
  showEmblem?: boolean;
}

export function BrandMark({ inverted = false, showEmblem = true }: BrandMarkProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      {showEmblem && (
        <span className="w-7 h-7 rounded-md overflow-hidden shrink-0 bg-[#063B2D] flex items-center justify-center ring-1 ring-black/10">
          {!imgError ? (
            <img
              src={EMBLEM_SRC}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <svg viewBox="0 0 24 24" className="w-4 h-4 text-[#C9A96E]" fill="none" stroke="currentColor" strokeWidth="1.75">
              <circle cx="9.5" cy="9.5" r="4.5" />
              <circle cx="14.5" cy="9.5" r="4.5" />
              <circle cx="9.5" cy="14.5" r="4.5" />
              <circle cx="14.5" cy="14.5" r="4.5" />
            </svg>
          )}
        </span>
      )}
      <span
        className={`font-display text-[19px] font-semibold tracking-tight leading-none whitespace-nowrap shrink-0 ${
          inverted ? 'text-white' : 'text-[#063B2D]'
        }`}
      >
        Bolão Inteligente
      </span>
    </span>
  );
}
