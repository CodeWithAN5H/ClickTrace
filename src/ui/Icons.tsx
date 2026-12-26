import type { SVGProps } from 'react';

export type IconName =
  | 'overview'
  | 'explore'
  | 'search'
  | 'sliders'
  | 'pause'
  | 'play'
  | 'arrow'
  | 'external'
  | 'x'
  | 'plus'
  | 'trash'
  | 'download'
  | 'upload'
  | 'back'
  | 'shield'
  | 'clock'
  | 'layers'
  | 'globe'
  | 'check'
  | 'info'
  | 'filter'
  | 'refresh'
  | 'edit';

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 18, ...rest }: IconProps) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  return (
    <svg {...common} {...rest}>
      {name === 'overview' && (
        <>
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" />
        </>
      )}
      {name === 'explore' && (
        <>
          <circle cx="5.5" cy="12" r="2.2" />
          <circle cx="18.5" cy="5.5" r="2.2" />
          <circle cx="18.5" cy="18.5" r="2.2" />
          <path d="M7.5 11l8.8-4.6M7.5 13l8.8 4.6" />
        </>
      )}
      {name === 'search' && (
        <>
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.5 4.5" />
        </>
      )}
      {name === 'sliders' && (
        <>
          <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
          <circle cx="15" cy="7" r="1.8" />
          <circle cx="9" cy="12" r="1.8" />
          <circle cx="17" cy="17" r="1.8" />
        </>
      )}
      {name === 'pause' && (
        <>
          <path d="M9 5.5v13M15 5.5v13" />
        </>
      )}
      {name === 'play' && <path d="M8 5.5l10 6.5-10 6.5z" fill="currentColor" stroke="none" />}
      {name === 'arrow' && <path d="M5 12h14M13 6l6 6-6 6" />}
      {name === 'external' && (
        <path d="M14 4h6v6M20 4l-8.5 8.5M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
      )}
      {name === 'x' && <path d="M6 6l12 12M18 6L6 18" />}
      {name === 'plus' && <path d="M12 5v14M5 12h14" />}
      {name === 'trash' && (
        <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6.5 7l.9 12.2a1 1 0 0 0 1 .8h7.2a1 1 0 0 0 1-.8L17.5 7M10 11v5.5M14 11v5.5" />
      )}
      {name === 'download' && <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14" />}
      {name === 'upload' && <path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 20h14" />}
      {name === 'back' && <path d="M14.5 6L8.5 12l6 6" />}
      {name === 'shield' && <path d="M12 3l7 2.8v5.7c0 4.2-2.9 7.4-7 9.5-4.1-2.1-7-5.3-7-9.5V5.8L12 3z" />}
      {name === 'clock' && (
        <>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 7.5V12l3 2" />
        </>
      )}
      {name === 'layers' && <path d="M12 3.5l8.5 4.6L12 12.7 3.5 8.1 12 3.5zM3.5 12.4l8.5 4.6 8.5-4.6M3.5 16.4l8.5 4.6 8.5-4.6" />}
      {name === 'globe' && (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.3 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.3-3.6-8.5S9.6 5.9 12 3.5z" />
        </>
      )}
      {name === 'check' && <path d="M5 12.5l4.5 4.5L19 7" />}
      {name === 'info' && (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 11v5M12 7.8v.2" />
        </>
      )}
      {name === 'filter' && <path d="M4 5.5h16l-6 7.3v5.7l-4 1.8v-7.5L4 5.5z" />}
      {name === 'refresh' && <path d="M20 11a8 8 0 1 0-2.2 5.8M20 5.5V11h-5.5" />}
      {name === 'edit' && <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3zM14 7l3 3" />}
    </svg>
  );
}
