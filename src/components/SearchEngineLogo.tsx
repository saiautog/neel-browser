import type { SearchEngineId } from '../types/browser';

interface SearchEngineLogoProps {
  engine: SearchEngineId;
  size?: number;
  monochrome?: boolean;
  className?: string;
}

export function SearchEngineLogo({
  engine,
  size = 16,
  monochrome = false,
  className = '',
}: SearchEngineLogoProps) {
  const shared = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true as const,
    className: `shrink-0 ${className}`.trim(),
  };

  // High-contrast gray / black / white tokens that adapt cleanly to Light & Dark themes
  const fg = 'var(--text-primary)';
  const mid = 'var(--text-muted)';
  const bg = 'var(--bg-surface)';

  switch (engine) {
    case 'duckduckgo':
      return (
        <svg {...shared}>
          <circle cx="12" cy="12" r="11" fill={monochrome ? fg : '#DE5833'} />
          <path
            d="M8.4 17.8c-.4-2.1-.6-4.2-.6-6.2 0-3 1.7-5 4.4-5 2.4 0 4 1.5 4.1 3.7.1 1.4-.4 2.7-1.1 3.5l.6 4H8.4z"
            fill={monochrome ? bg : '#FFFFFF'}
          />
          <path
            d="M15.1 10.6c1.4-.2 2.9-.1 3.5.5.4.4.3 1.1-.4 1.4-1 .5-2.3.5-3.4.3l.3-2.2z"
            fill={monochrome ? mid : '#F6B93B'}
          />
          <circle cx="13.2" cy="9.9" r="0.95" fill={monochrome ? fg : '#1E293B'} />
          <path
            d="M9.7 15.8l2.2 1-2.2 1v-2zm4.6 0l-2.2 1 2.2 1v-2z"
            fill={monochrome ? mid : '#2FA84F'}
          />
          <circle cx="12" cy="16.8" r="0.85" fill={monochrome ? fg : '#238636'} />
        </svg>
      );

    case 'brave':
      return (
        <svg {...shared}>
          <path
            d="M12 2.2L4.2 5.4l1.1 6.7c.7 4.2 3.4 7.7 6.7 9.7 3.3-2 6-5.5 6.7-9.7l1.1-6.7L12 2.2z"
            fill={monochrome ? fg : '#FB542B'}
          />
          <path
            d="M12 5.2L7.3 7.6l1.3 4.3 3.4 2.1 3.4-2.1 1.3-4.3L12 5.2z"
            fill={monochrome ? bg : '#FFFFFF'}
            fillOpacity="0.95"
          />
          <path
            d="M10.1 10.4l1.9 1.1 1.9-1.1-.6 3.5-1.3.9-1.3-.9-.6-3.5z"
            fill={monochrome ? fg : '#FB542B'}
          />
        </svg>
      );

    case 'startpage':
      return (
        <svg {...shared}>
          <circle cx="12" cy="12" r="11" fill={monochrome ? fg : '#2E45E5'} />
          <circle cx="11" cy="11" r="4.6" stroke={monochrome ? bg : '#FFFFFF'} strokeWidth="2.3" />
          <path
            d="M14.5 14.5l3.5 3.5"
            stroke={monochrome ? mid : '#7DD3FC'}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'ecosia':
      return (
        <svg {...shared}>
          <circle cx="12" cy="12" r="11" fill={monochrome ? fg : '#008060'} />
          <path
            d="M16.8 7.2C11.7 7.2 8 10.4 8 15.3c0 .6.1 1.2.2 1.7.5.1 1.1.2 1.7.2 4.8 0 7.7-3.6 7.7-8.7 0-.5-.1-.9-.2-1.3h-.6z"
            fill={monochrome ? bg : '#86EFAC'}
          />
          <path
            d="M7.6 17.2c1.8-2.6 4.4-4.7 7.5-6.2"
            stroke={monochrome ? fg : '#00664D'}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'qwant':
      return (
        <svg {...shared}>
          <circle
            cx="12"
            cy="11.5"
            r="7.5"
            stroke={monochrome ? fg : '#5C97FF'}
            strokeWidth="3.2"
          />
          <path
            d="M12 4a7.5 7.5 0 0 1 7.5 7.5"
            stroke={monochrome ? mid : '#EB5757'}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M19.5 11.5a7.5 7.5 0 0 1-7.5 7.5"
            stroke={monochrome ? fg : '#F2C94C'}
            strokeOpacity={monochrome ? '0.6' : '1'}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M15.8 15.6l3.9 4"
            stroke={monochrome ? fg : '#27AE60'}
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'kagi':
      return (
        <svg {...shared}>
          <circle cx="12" cy="12" r="11" fill={monochrome ? fg : '#FFB319'} />
          <path
            d="M9 6.8v10.4M9.4 12.2l5.6-5.2M11.6 10.6l4 6.6"
            stroke={monochrome ? bg : '#1E293B'}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'google':
      return (
        <svg {...shared}>
          <path
            d="M21.6 12.23c0-.72-.06-1.42-.19-2.09H12v3.96h5.39a4.6 4.6 0 0 1-2 3.02v2.51h3.23c1.89-1.74 2.98-4.3 2.98-7.4z"
            fill={monochrome ? fg : '#4285F4'}
          />
          <path
            d="M12 22c2.7 0 4.96-.9 6.62-2.42l-3.23-2.51c-.9.6-2.04.96-3.39.96-2.6 0-4.81-1.76-5.6-4.12H3.07v2.59A10 10 0 0 0 12 22z"
            fill={monochrome ? mid : '#34A853'}
          />
          <path
            d="M6.4 13.91A5.97 5.97 0 0 1 6.08 12c0-.66.12-1.31.32-1.91V7.5H3.07A10 10 0 0 0 2 12c0 1.61.39 3.14 1.07 4.5l3.33-2.59z"
            fill={monochrome ? fg : '#FBBC05'}
            fillOpacity={monochrome ? '0.45' : '1'}
          />
          <path
            d="M12 5.97c1.47 0 2.79.51 3.83 1.5l2.87-2.87C16.95 2.98 14.7 2 12 2A10 10 0 0 0 3.07 7.5l3.33 2.59c.79-2.36 3-4.12 5.6-4.12z"
            fill={monochrome ? fg : '#EA4335'}
            fillOpacity={monochrome ? '0.82' : '1'}
          />
        </svg>
      );

    case 'bing':
      return (
        <svg {...shared}>
          <path
            d="M6.2 3.2l3.8 1.4v10.2l5.6-3.2-2.5-1.1-1.5-3.6 7.4 2.7v3.9l-9.2 5.5-3.6-2.1V3.2z"
            fill={monochrome ? fg : '#008373'}
          />
          <path d="M10 14.8l5.6-3.2 3.4 1.9-9.2 5.5.2-4.2z" fill={monochrome ? mid : '#22C5AC'} />
        </svg>
      );

    case 'yahoo':
      return (
        <svg {...shared}>
          <rect x="2" y="2" width="20" height="20" rx="5.5" fill={monochrome ? fg : '#6001D2'} />
          <path
            d="M6.6 8.3l3.1 6.3-1.4 3.1h2.3l4.6-9.4h-2.3l-2.1 4.5-1.9-4.5H6.6z"
            fill={monochrome ? bg : '#FFFFFF'}
          />
          <path d="M16.9 7.6l-.8 5.2h1.9l.8-5.2h-1.9z" fill={monochrome ? bg : '#FFFFFF'} />
          <circle cx="16.7" cy="15.3" r="1.15" fill={monochrome ? bg : '#FFFFFF'} />
        </svg>
      );

    case 'perplexity':
      return (
        <svg {...shared}>
          <rect x="2" y="2" width="20" height="20" rx="5.5" fill={monochrome ? fg : '#1F8A97'} />
          <path
            d="M12 5.5v13M7.2 8.2L12 12l4.8-3.8M7.2 15.8L12 12l4.8 3.8M7.2 8.2v7.6M16.8 8.2v7.6"
            stroke={monochrome ? bg : '#FFFFFF'}
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'wikipedia':
      return (
        <svg {...shared}>
          <circle
            cx="12"
            cy="12"
            r="10.5"
            fill={bg}
            stroke={monochrome ? mid : 'var(--border-strong)'}
            strokeWidth="1.2"
          />
          <path
            d="M5.7 8.4l2.7 8.1h.9l2.7-6.3 2.7 6.3h.9l2.7-8.1h-1.6l-1.7 5.5-2.3-5.5h-1.4L9 13.9 7.3 8.4H5.7z"
            fill={fg}
          />
        </svg>
      );

    case 'youtube':
      return (
        <svg {...shared}>
          <rect x="2" y="5" width="20" height="14" rx="4.2" fill={monochrome ? fg : '#FF0000'} />
          <path d="M10.1 9.2l5.2 2.8-5.2 2.8V9.2z" fill={monochrome ? bg : '#FFFFFF'} />
        </svg>
      );
  }
}
