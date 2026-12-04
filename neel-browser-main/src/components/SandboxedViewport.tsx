import { useCallback, useEffect, useRef } from 'react';

interface SandboxedViewportProps {
  title: string;
  sanitizedHtml: string;
  bridgeToken: string;
  isMuted?: boolean;
  onNavigateLink: (url: string, newTab: boolean) => void;
  onDownloadLink: (url: string, fileName: string) => void;
}

export function SandboxedViewport({
  title,
  sanitizedHtml,
  bridgeToken,
  isMuted = false,
  onNavigateLink,
  onDownloadLink,
}: SandboxedViewportProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const pushMuteState = useCallback(
    (muted: boolean) => {
      try {
        iframeRef.current?.contentWindow?.postMessage(
          {
            type: 'neel:set-mute',
            token: bridgeToken,
            muted,
          },
          '*',
        );
      } catch {
        // Ignore frame not ready
      }
    },
    [bridgeToken],
  );

  useEffect(() => {
    pushMuteState(isMuted);
  }, [isMuted, pushMuteState]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }
      const data = event.data as {
        type?: unknown;
        token?: unknown;
        url?: unknown;
        newTab?: unknown;
        fileName?: unknown;
      } | null;

      if (
        !data ||
        (data.type !== 'neel:navigate' && data.type !== 'neel:download') ||
        data.token !== bridgeToken
      ) {
        return;
      }

      if (typeof data.url !== 'string') return;
      try {
        const parsed = new URL(data.url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
        if (data.type === 'neel:download') {
          onDownloadLink(parsed.toString(), typeof data.fileName === 'string' ? data.fileName : '');
        } else {
          onNavigateLink(parsed.toString(), Boolean(data.newTab));
        }
      } catch {
        // Ignore malformed URLs
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [bridgeToken, onDownloadLink, onNavigateLink]);

  return (
    <iframe
      ref={iframeRef}
      title={title}
      srcDoc={sanitizedHtml}
      onLoad={() => pushMuteState(isMuted)}
      sandbox="allow-scripts allow-forms allow-downloads"
      referrerPolicy="no-referrer"
      className="w-full h-full border-0 bg-white block"
    />
  );
}
