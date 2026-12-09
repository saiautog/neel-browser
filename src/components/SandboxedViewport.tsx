import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  type ForwardRefExoticComponent,
  type RefAttributes,
} from 'react';

interface SandboxedViewportProps {
  title: string;
  sanitizedHtml: string;
  bridgeToken: string;
  isMuted?: boolean;
  onNavigateLink: (url: string, newTab: boolean) => void;
  onDownloadLink: (url: string, fileName: string) => void;
  /** Find in page results bubble up from the sanitized page. */
  onFindStats?: (count: number, active: number) => void;
  /** Text fragment to scroll to after the iframe loads (#:~:text=...). */
  textFragment?: string;
  /** Selected text from a right-click on the page bubbles up here. */
  onSelection?: (text: string, x: number, y: number) => void;
}

export interface SandboxedViewportHandle {
  iframe: HTMLIFrameElement | null;
  /** Find in the sanitized page (query + direction). */
  find: (query: string, direction: 'set' | 'next' | 'prev' | 'clear') => void;
  /** Toggle Picture-in-Picture on the page video. */
  togglePictureInPicture: () => void;
}

const SandboxedViewportInner = forwardRef<SandboxedViewportHandle, SandboxedViewportProps>(
  (
    {
      title,
      sanitizedHtml,
      bridgeToken,
      isMuted = false,
      onNavigateLink,
      onDownloadLink,
      onFindStats,
      textFragment,
      onSelection,
    },
    ref,
  ) => {
    const iframeRef = useRef<HTMLIFrameElement | null>(null);

    const postFind = useCallback(
      (query: string, direction: 'set' | 'next' | 'prev' | 'clear') => {
        try {
          iframeRef.current?.contentWindow?.postMessage(
            {
              type: 'neel:find',
              token: bridgeToken,
              query,
              direction,
            },
            '*',
          );
        } catch {
          // Ignore frame not ready
        }
      },
      [bridgeToken],
    );

    const postScrollToText = useCallback(() => {
      if (!textFragment) return;
      try {
        iframeRef.current?.contentWindow?.postMessage(
          {
            type: 'neel:scroll-to-text',
            token: bridgeToken,
            text: textFragment,
          },
          '*',
        );
      } catch {
        // Ignore frame not ready
      }
    }, [bridgeToken, textFragment]);

    const postPictureInPicture = useCallback(() => {
      try {
        iframeRef.current?.contentWindow?.postMessage(
          {
            type: 'neel:picture-in-picture',
            token: bridgeToken,
          },
          '*',
        );
      } catch {
        // Ignore frame not ready
      }
    }, [bridgeToken]);

    useImperativeHandle(
      ref,
      () => ({
        iframe: iframeRef.current,
        find: postFind,
        togglePictureInPicture: postPictureInPicture,
      }),
      [iframeRef, postFind, postPictureInPicture],
    );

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
      postScrollToText();
    }, [isMuted, pushMuteState, postScrollToText]);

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
          count?: unknown;
          active?: unknown;
          text?: unknown;
          x?: unknown;
          y?: unknown;
        } | null;

        if (!data || data.token !== bridgeToken) {
          return;
        }

        if (data.type === 'neel:navigate') {
          if (typeof data.url !== 'string') return;
          try {
            const parsed = new URL(data.url);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
            onNavigateLink(parsed.toString(), Boolean(data.newTab));
          } catch {
            // Ignore malformed URLs
          }
        } else if (data.type === 'neel:download') {
          if (typeof data.url !== 'string') return;
          try {
            const parsed = new URL(data.url);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
            onDownloadLink(
              parsed.toString(),
              typeof data.fileName === 'string' ? data.fileName : '',
            );
          } catch {
            // Ignore malformed URLs
          }
        } else if (data.type === 'neel:find-stats') {
          if (typeof data.count === 'number' && typeof data.active === 'number' && onFindStats) {
            onFindStats(data.count, data.active);
          }
        } else if (data.type === 'neel:selection') {
          if (
            typeof data.text === 'string' &&
            typeof data.x === 'number' &&
            typeof data.y === 'number' &&
            onSelection
          ) {
            onSelection(data.text, data.x, data.y);
          }
        }
      };

      window.addEventListener('message', handleMessage);
      return () => window.removeEventListener('message', handleMessage);
    }, [bridgeToken, onDownloadLink, onNavigateLink, onFindStats, onSelection]);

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
  },
);

export const SandboxedViewport: ForwardRefExoticComponent<
  SandboxedViewportProps & RefAttributes<SandboxedViewportHandle>
> = SandboxedViewportInner;
