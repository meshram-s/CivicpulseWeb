import React, { useState } from 'react';
import { resolveMediaUrl } from '../lib/api';

interface BeforeAfterSliderProps {
  beforeUrl: string;
  afterUrl: string;
  label?: string;
}

export const BeforeAfterSlider: React.FC<BeforeAfterSliderProps> = ({
  beforeUrl,
  afterUrl,
  label = 'Before / After Comparison',
}) => {
  const [pos, setPos] = useState(50);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
        <span>{label}</span>
        <span>{pos}%</span>
      </div>
      <div className="relative h-64 w-full overflow-hidden rounded-card border border-slate-200 dark:border-slate-700 bg-slate-900 select-none">
        <img
          src={resolveMediaUrl(afterUrl)}
          alt="After repair"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div
          className="absolute inset-y-0 left-0 overflow-hidden"
          style={{ width: `${pos}%` }}
        >
          <img
            src={resolveMediaUrl(beforeUrl)}
            alt="Before repair"
            className="h-full max-w-none object-cover"
            style={{ width: '100vw', maxWidth: '640px' }}
          />
        </div>
        <div
          className="absolute inset-y-0 w-0.5 bg-white shadow-lg"
          style={{ left: `${pos}%` }}
        >
          <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white px-1.5 py-1 text-[10px] font-bold text-slate-800 shadow">
            ↔
          </div>
        </div>
        <span className="absolute left-2 top-2 rounded bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
          BEFORE
        </span>
        <span className="absolute right-2 top-2 rounded bg-green-700/80 px-2 py-0.5 text-[10px] font-semibold text-white">
          AFTER
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={pos}
        onChange={(e) => setPos(Number(e.target.value))}
        aria-label="Adjust before and after comparison slider"
        className="w-full accent-primary"
      />
    </div>
  );
};
