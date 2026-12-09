import { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import {
  closeNativeWindow,
  isNativeWindowMaximized,
  listenNativeWindowResize,
  minimizeNativeWindow,
  toggleNativeWindowMaximize,
} from '../utils/tauriBridge';

interface WindowControlsProps {
  className?: string;
}

export function WindowControls({ className = '' }: WindowControlsProps) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let active = true;
    let dispose: (() => void) | undefined;

    const refresh = () => {
      void isNativeWindowMaximized().then((value) => {
        if (active) setMaximized(value);
      });
    };

    refresh();
    void listenNativeWindowResize(() => refresh()).then((unlisten) => {
      if (active) dispose = unlisten;
      else unlisten();
    });

    return () => {
      active = false;
      dispose?.();
    };
  }, []);

  const handleMaximize = async () => {
    const next = await toggleNativeWindowMaximize();
    setMaximized(next);
  };

  const buttonClass =
    'flex items-center justify-center w-9 h-7 rounded-md transition-colors duration-150 cursor-pointer hover:bg-[var(--bg-surface-hover)]';

  return (
    <div className={`flex items-center gap-0.5 shrink-0 ${className}`}>
      <button
        type="button"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => void minimizeNativeWindow()}
        title="Minimize"
        aria-label="Minimize window"
        className={buttonClass}
        style={{ color: 'var(--text-secondary)' }}
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => void handleMaximize()}
        title={maximized ? 'Restore' : 'Maximize'}
        aria-label={maximized ? 'Restore window' : 'Maximize window'}
        className={buttonClass}
        style={{ color: 'var(--text-secondary)' }}
      >
        {maximized ? <Copy className="w-3.5 h-3.5" /> : <Square className="w-3 h-3" />}
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => void closeNativeWindow()}
        title="Close"
        aria-label="Close window"
        data-neel-preserve-hover=""
        className={`${buttonClass} hover:!bg-[#e81123] hover:!text-white`}
        style={{ color: 'var(--text-secondary)' }}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
