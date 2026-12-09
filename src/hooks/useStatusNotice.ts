import { useCallback, useEffect, useRef, useState } from 'react';

export interface StatusNotice {
  statusNotice: string | null;
  flashNotice: (message: string) => void;
}

export function useStatusNotice(): StatusNotice {
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const flashNotice = useCallback((message: string) => {
    setStatusNotice(message);
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setStatusNotice(null);
      noticeTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  return { statusNotice, flashNotice };
}
