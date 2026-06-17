import type { CSSProperties } from 'react';

/**
 * Monochrome vector icon set — single-color strokes/fills via currentColor,
 * drawn on a 24×24 grid (Feather-ish: round caps, 1.7 stroke).
 */
export type IconName =
  | 'forge' | 'metals' | 'energy' | 'grains' | 'softs' | 'livestock'
  | 'star' | 'starFill' | 'users' | 'scale' | 'mail' | 'sliders' | 'bars'
  | 'trophy' | 'medal' | 'warning' | 'pause' | 'ban' | 'refresh' | 'inbox'
  | 'calendar' | 'candles' | 'lineChart' | 'areaChart' | 'trendUp' | 'trendDown' | 'edit'
  | 'bot' | 'power' | 'play' | 'flatten';

const P: Record<IconName, JSX.Element> = {
  // filled anvil — the brand mark
  forge: (
    <g fill="currentColor" stroke="none">
      <path d="M3.5 5.5H15c2.5 0 4.5-.8 6-2.3 0 4.2-3 6.8-7 6.8h-4c-4 0-6.5-1.8-6.5-4.5Z" />
      <path d="M10.6 10h2.8l.9 4h-4.6Z" />
      <path d="M7.4 14h9.2l2 3.5V19H5.4v-1.5Z" />
    </g>
  ),
  metals: (
    <path d="M3 17.5l1.8-4h4.9l1.8 4Zm9.5 0 1.8-4h4.9l1.8 4ZM7.8 11l1.8-4h4.8l1.8 4Z" />
  ),
  energy: <path d="M12 3.5c0 0-5.8 6.7-5.8 11.1a5.8 5.8 0 0 0 11.6 0C17.8 10.2 12 3.5 12 3.5Z" />,
  grains: (
    <g>
      <path d="M12 20.5V6.6" />
      <path d="M12 10.8C9.6 11 7.9 9.8 7.6 7.5c2.5-.2 4.2 1.1 4.4 3.3Z" />
      <path d="M12 10.8c2.4.2 4.1-1 4.4-3.3-2.5-.2-4.2 1.1-4.4 3.3Z" />
      <path d="M12 15.2c-2.4.2-4.1-1-4.4-3.3 2.5-.2 4.2 1.1 4.4 3.3Z" />
      <path d="M12 15.2c2.4.2 4.1-1 4.4-3.3-2.5-.2-4.2 1.1-4.4 3.3Z" />
      <path d="M12 6.6c-1-1.3-1-2.7 0-4.1 1 1.4 1 2.8 0 4.1Z" />
    </g>
  ),
  softs: (
    <g>
      <path d="M5 9.5h11V14a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5Z" />
      <path d="M16 10.5h1.6a2.7 2.7 0 0 1 0 5.4H16" />
      <path d="M8.7 6.7c0-1 .9-1.3.9-2.4M12.4 6.7c0-1 .9-1.3.9-2.4" />
    </g>
  ),
  livestock: (
    <g>
      <path d="M7.3 5.1C5.5 5.1 4.3 3.9 4.3 2.1M16.7 5.1c1.8 0 3-1.2 3-3" />
      <path d="M7.3 5h9.4v6.2a4.7 4.7 0 0 1-9.4 0Z" />
      <path d="M7.3 6.9c-1.5 0-2.7.8-3.2 1.9M16.7 6.9c1.5 0 2.7.8 3.2 1.9" />
      <circle cx="10.1" cy="12.4" r=".62" fill="currentColor" stroke="none" />
      <circle cx="13.9" cy="12.4" r=".62" fill="currentColor" stroke="none" />
    </g>
  ),
  star: (
    <path d="M12 3.8l2.35 4.8 5.25.7-3.8 3.7.9 5.2L12 15.7l-4.7 2.5.9-5.2-3.8-3.7 5.25-.7Z" />
  ),
  starFill: (
    <path
      d="M12 3.8l2.35 4.8 5.25.7-3.8 3.7.9 5.2L12 15.7l-4.7 2.5.9-5.2-3.8-3.7 5.25-.7Z"
      fill="currentColor"
    />
  ),
  users: (
    <g>
      <circle cx="9" cy="8.2" r="3.1" />
      <path d="M3.6 19c.4-3 2.7-4.8 5.4-4.8s5 1.8 5.4 4.8" />
      <path d="M15.4 5.6a3.1 3.1 0 0 1 0 5.2M17.3 14.6c2 .6 3.2 2.1 3.5 4.4" />
    </g>
  ),
  scale: (
    <g>
      <path d="M12 4.5v15M8.5 19.5h7M5.8 6.5h12.4" />
      <path d="M5.8 6.5 3.4 11.7M5.8 6.5l2.4 5.2M18.2 6.5l-2.4 5.2M18.2 6.5l2.4 5.2" />
      <path d="M3.4 11.7a2.4 2.4 0 0 0 4.8 0M15.8 11.7a2.4 2.4 0 0 0 4.8 0" />
    </g>
  ),
  mail: (
    <g>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <path d="m4.5 7.5 7.5 5.5 7.5-5.5" />
    </g>
  ),
  sliders: (
    <g>
      <path d="M4 7h6.6M14.4 7H20M4 12h1.6M9.4 12H20M4 17h8.6M16.4 17H20" />
      <circle cx="12.5" cy="7" r="1.9" />
      <circle cx="7.5" cy="12" r="1.9" />
      <circle cx="14.5" cy="17" r="1.9" />
    </g>
  ),
  bars: <path d="M4 20.5h16.5M7 20.5v-6M12 20.5V9M17 20.5V4.5" />,
  trophy: (
    <g>
      <path d="M7.5 4.5h9V9a4.5 4.5 0 0 1-9 0Z" />
      <path d="M7.5 5.5H4.2a3.3 3.3 0 0 0 3.4 4.1M16.5 5.5h3.3a3.3 3.3 0 0 1-3.4 4.1" />
      <path d="M12 13.5V17M8.5 20h7M10 17h4" />
    </g>
  ),
  medal: (
    <g>
      <circle cx="12" cy="14.4" r="4.6" />
      <path d="M9.3 10.7 6 3.5h4.1L12 7.6l1.9-4.1H18l-3.3 7.2" />
    </g>
  ),
  warning: (
    <g>
      <path d="M12 4 21 19.6H3Z" />
      <path d="M12 9.8v4.3" />
      <circle cx="12" cy="16.7" r=".6" fill="currentColor" stroke="none" />
    </g>
  ),
  pause: <path d="M9.2 5.5v13M14.8 5.5v13" />,
  ban: (
    <g>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M6.3 6.3l11.4 11.4" />
    </g>
  ),
  refresh: (
    <g>
      <path d="M19.7 12a7.7 7.7 0 1 1-2.2-5.4" />
      <path d="M20 3.7v3.8h-3.8" />
    </g>
  ),
  inbox: (
    <g>
      <path d="M6.6 5.5h10.8l2.1 8v4.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V13.5Z" />
      <path d="M4.5 13.5h4l1.5 2.5h4l1.5-2.5h4" />
    </g>
  ),
  calendar: (
    <g>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2" />
      <path d="M4 10h16M8.5 3.5v3.5M15.5 3.5v3.5" />
    </g>
  ),
  candles: (
    <g>
      <path d="M8.3 4.5v3M8.3 16.5v3M15.7 3.5v3M15.7 13.5v3.5" />
      <rect x="6.4" y="7.5" width="3.8" height="9" rx=".8" />
      <rect x="13.8" y="6.5" width="3.8" height="7" rx=".8" />
    </g>
  ),
  lineChart: <path d="M3.5 17.5 9.2 11.5l3.6 3.2 7.7-8.2" />,
  areaChart: (
    <g>
      <path d="M3.5 17.5 9.2 11.5l3.6 3.2 7.7-8.2V19.5H3.5Z" fill="currentColor" fillOpacity=".22" stroke="none" />
      <path d="M3.5 17.5 9.2 11.5l3.6 3.2 7.7-8.2" />
    </g>
  ),
  trendUp: (
    <g>
      <path d="M3.5 16.5 9 11l3.4 3 7-7.4" />
      <path d="M14.8 6.6h4.6v4.6" />
    </g>
  ),
  trendDown: (
    <g>
      <path d="M3.5 7.5 9 13l3.4-3 7 7.4" />
      <path d="M14.8 17.4h4.6v-4.6" />
    </g>
  ),
  edit: (
    <g>
      <path d="M4 20l.9-3.8L16.2 4.9a1.9 1.9 0 0 1 2.7 0l.2.2a1.9 1.9 0 0 1 0 2.7L7.8 19.1Z" />
      <path d="M14.6 6.5l2.9 2.9" />
    </g>
  ),
  bot: (
    <g>
      <rect x="4.5" y="8" width="15" height="10.5" rx="2.6" />
      <path d="M12 4.4v3.6" />
      <circle cx="12" cy="3.4" r="1.15" />
      <circle cx="9.3" cy="13.1" r="1.05" fill="currentColor" stroke="none" />
      <circle cx="14.7" cy="13.1" r="1.05" fill="currentColor" stroke="none" />
      <path d="M2.7 11.8v3M21.3 11.8v3" />
    </g>
  ),
  power: (
    <g>
      <path d="M12 3.5v7" />
      <path d="M7.3 6.6a7 7 0 1 0 9.4 0" />
    </g>
  ),
  play: <path d="M7.5 5.5 18 12 7.5 18.5Z" fill="currentColor" />,
  flatten: (
    <g>
      <path d="M4 12h16" />
      <path d="M9 7.5 4.5 12 9 16.5M15 7.5 19.5 12 15 16.5" />
    </g>
  ),
};

export default function Icon({
  name, size = 15, style, className, title, color,
}: {
  name: IconName;
  size?: number;
  style?: CSSProperties;
  className?: string;
  title?: string;
  color?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={{ flex: '0 0 auto', verticalAlign: '-0.16em', color, ...style }}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title ? <title>{title}</title> : null}
      {P[name]}
    </svg>
  );
}

const CATEGORY_MAP: Record<string, IconName> = {
  Metals: 'metals',
  Energy: 'energy',
  Grains: 'grains',
  Softs: 'softs',
  Livestock: 'livestock',
};

export function CategoryIcon({ category, size = 13, style }: { category: string; size?: number; style?: CSSProperties }) {
  const name = CATEGORY_MAP[category];
  return name ? <Icon name={name} size={size} style={style} /> : null;
}
