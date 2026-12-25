import React from 'react';
import { PawPrint } from 'lucide-react';

export interface AnimalSpeciesIconProps {
  speciesCode?: string | null;
  className?: string;
}

const SPECIES_COLOR_MAP: Record<string, { bg: string; stroke: string; badge: string }> = {
  CATTLE: { bg: 'bg-emerald-50 border-emerald-200', stroke: '#135D43', badge: 'text-emerald-800' },
  BUFFALO: { bg: 'bg-sky-50 border-sky-200', stroke: '#0369A1', badge: 'text-sky-800' },
  GOAT: { bg: 'bg-amber-50 border-amber-200', stroke: '#B45309', badge: 'text-amber-800' },
  SHEEP: { bg: 'bg-indigo-50 border-indigo-200', stroke: '#4338CA', badge: 'text-indigo-800' },
};

export function getSpeciesTheme(speciesCode?: string | null) {
  const code = String(speciesCode || '').trim().toUpperCase();
  return (
    SPECIES_COLOR_MAP[code] || {
      bg: 'bg-slate-50 border-slate-200',
      stroke: '#334155',
      badge: 'text-slate-700',
    }
  );
}

/**
 * Consistent Lucide-stroke SVG icon set distinguishing livestock species without emojis.
 */
export const AnimalSpeciesIcon: React.FC<AnimalSpeciesIconProps> = ({
  speciesCode,
  className = 'w-4 h-4',
}) => {
  const code = String(speciesCode || '').trim().toUpperCase();

  if (code === 'CATTLE') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <path d="M5 6c-1.5-1.5-2-3.5-1-5 1.5 1 2.5 2 3.5 3.5" />
        <path d="M19 6c1.5-1.5 2-3.5 1-5-1.5 1-2.5 2-3.5 3.5" />
        <path d="M7.5 4.5h9l1.5 5-2 7.5a3 3 0 0 1-2.9 2h-2.2A3 3 0 0 1 8 17l-2-7.5 1.5-5z" />
        <path d="M5.5 8.5l-2.5 1 .5 2.5 2.5-.5" />
        <path d="M18.5 8.5l2.5 1-.5 2.5-2.5-.5" />
        <circle cx="9.5" cy="10" r="0.6" fill="currentColor" />
        <circle cx="14.5" cy="10" r="0.6" fill="currentColor" />
        <path d="M10 15.5h4" />
      </svg>
    );
  }

  if (code === 'BUFFALO') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <path d="M6.5 6.5C3 6.5 1.5 4 3 2c.5 2 2 3 4.5 3" />
        <path d="M17.5 6.5C21 6.5 22.5 4 21 2c-.5 2-2 3-4.5 3" />
        <path d="M7 5h10l2 5.5-2.5 7.5a3 3 0 0 1-2.8 2h-3.4a3 3 0 0 1-2.8-2L5 10.5 7 5z" />
        <circle cx="9.5" cy="10.5" r="0.6" fill="currentColor" />
        <circle cx="14.5" cy="10.5" r="0.6" fill="currentColor" />
        <path d="M9.5 16h5" />
      </svg>
    );
  }

  if (code === 'GOAT') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <path d="M9 5c-1-2.5-2.5-3.5-4-3" />
        <path d="M15 5c1-2.5 2.5-3.5 4-3" />
        <path d="M8 6h8l2 5-3.5 8a2.2 2.2 0 0 1-2 1.2h-1A2.2 2.2 0 0 1 9.5 19L6 11l2-5z" />
        <path d="M5.5 9.5l-2 1.5 1.5 1.5" />
        <path d="M18.5 9.5l2 1.5-1.5 1.5" />
        <circle cx="10" cy="10.5" r="0.6" fill="currentColor" />
        <circle cx="14" cy="10.5" r="0.6" fill="currentColor" />
        <path d="M12 20.2V22" />
      </svg>
    );
  }

  if (code === 'SHEEP') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <path d="M7.5 6.5a2.5 2.5 0 0 1 4.5-1 2.5 2.5 0 0 1 4.5 1 2.5 2.5 0 0 1 2 3.5" />
        <path d="M5.5 10a2.5 2.5 0 0 1 2-3.5" />
        <path d="M7.5 9.5l-1 6.5a4 4 0 0 0 4 3.5h3a4 4 0 0 0 4-3.5l-1-6.5" />
        <path d="M5.5 10.5l-2.5 1 .5 2 2-.5" />
        <path d="M18.5 10.5l2.5 1-.5 2-2-.5" />
        <circle cx="10" cy="12" r="0.6" fill="currentColor" />
        <circle cx="14" cy="12" r="0.6" fill="currentColor" />
      </svg>
    );
  }

  return <PawPrint className={className} aria-hidden="true" />;
};
