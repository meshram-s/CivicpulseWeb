import React, { useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';

interface PhotoUploaderProps {
  files: File[];
  onChange: (files: File[]) => void;
  maxFiles?: number;
  label?: string;
}

async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= 1.2 * 1024 * 1024) {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const maxDim = 1400;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          if (!blob) return resolve(file);
          resolve(
            new File([blob], file.name.replace(/\.\w+$/, '.jpg'), {
              type: 'image/jpeg',
            }),
          );
        },
        'image/jpeg',
        0.82,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export const PhotoUploader: React.FC<PhotoUploaderProps> = ({
  files,
  onChange,
  maxFiles = 5,
  label = 'Add Photos (camera or gallery)',
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [compressing, setCompressing] = useState(false);

  const handleSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (!selected.length) return;
    setCompressing(true);
    try {
      const compressed = await Promise.all(selected.map(compressImage));
      onChange([...files, ...compressed].slice(0, maxFiles));
    } finally {
      setCompressing(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
          {label} ({files.length}/{maxFiles})
        </span>
        {compressing && <span className="text-xs text-primary">Compressing...</span>}
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {files.map((file, idx) => {
          const preview = URL.createObjectURL(file);
          return (
            <div
              key={`${file.name}-${idx}`}
              className="relative aspect-square overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100"
            >
              <img src={preview} alt={`Upload ${idx + 1}`} className="h-full w-full object-cover" />
              <button
                type="button"
                aria-label="Remove photo"
                onClick={() => onChange(files.filter((_, i) => i !== idx))}
                className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white hover:bg-red-600"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        {files.length < maxFiles && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-primary/40 bg-primary-light/30 text-primary transition hover:border-primary hover:bg-primary-light/50"
          >
            <Camera className="h-6 w-6" aria-hidden="true" />
            <span className="text-[11px] font-medium">Add Photo</span>
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        multiple={maxFiles > 1}
        className="hidden"
        onChange={handleSelect}
      />
    </div>
  );
};
