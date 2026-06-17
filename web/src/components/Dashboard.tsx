import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import GridLayout, { WidthProvider, type Layout } from 'react-grid-layout';
import { api } from '../lib/api';
import { toast, useSession, useUI } from '../store';
import TradeChart from './TradeChart';
import OrderTicket from './OrderTicket';
import OrderBook from './OrderBook';
import TradesFeed from './TradesFeed';
import Watchlist from './Watchlist';
import PositionsPanel from './PositionsPanel';
import PortfolioSummary from './PortfolioSummary';
import Movers from './Movers';
import EconCalendar from './EconCalendar';
import Icon from './Icon';
import type { DashboardConfig } from '../lib/types';

const Grid = WidthProvider(GridLayout);

interface WidgetDef {
  id: string;
  title: string;
  sim?: boolean; // shows "simulated" chip
  min: { w: number; h: number };
  render: (symbol: string) => JSX.Element;
}

const WIDGETS: WidgetDef[] = [
  { id: 'watchlist', title: 'Markets', min: { w: 2, h: 6 }, render: () => <Watchlist /> },
  { id: 'chart', title: 'Chart', min: { w: 4, h: 6 }, render: (s) => <TradeChart symbol={s} /> },
  { id: 'ticket', title: 'Order Ticket', min: { w: 2, h: 8 }, render: (s) => <OrderTicket symbol={s} /> },
  { id: 'book', title: 'Depth', sim: true, min: { w: 2, h: 6 }, render: (s) => <OrderBook symbol={s} /> },
  { id: 'trades', title: 'Time & Sales', sim: true, min: { w: 2, h: 6 }, render: (s) => <TradesFeed symbol={s} /> },
  { id: 'positions', title: 'Positions & Orders', min: { w: 4, h: 5 }, render: () => <PositionsPanel /> },
  { id: 'portfolio', title: 'Portfolio', min: { w: 2, h: 5 }, render: () => <PortfolioSummary /> },
  { id: 'movers', title: 'Top Movers', min: { w: 2, h: 6 }, render: () => <Movers /> },
  { id: 'calendar', title: 'Economic Calendar', min: { w: 2, h: 6 }, render: () => <EconCalendar /> },
];

const DEFAULT: DashboardConfig = {
  widgets: ['watchlist', 'chart', 'ticket', 'book', 'positions', 'portfolio'],
  layout: [
    { i: 'watchlist', x: 0, y: 0, w: 4, h: 18 },
    { i: 'chart', x: 4, y: 0, w: 11, h: 18 },
    { i: 'ticket', x: 15, y: 0, w: 5, h: 18 },
    { i: 'book', x: 0, y: 18, w: 4, h: 13 },
    { i: 'positions', x: 4, y: 18, w: 11, h: 13 },
    { i: 'portfolio', x: 15, y: 18, w: 5, h: 13 },
  ],
};

const COLS = 20;
const ROW_H = 24;

export default function Dashboard() {
  const symbol = useUI((s) => s.selectedSymbol);
  const editing = useUI((s) => s.editingLayout);
  const setEditing = useUI((s) => s.setEditing);
  const saved = useSession((s) => s.dashboard);
  const setDashboard = useSession((s) => s.setDashboard);

  const [config, setConfig] = useState<DashboardConfig>(saved ?? DEFAULT);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (saved) setConfig(saved);
  }, [saved]);

  const persist = useCallback(
    (next: DashboardConfig) => {
      setConfig(next);
      setDashboard(next);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        api.put('/api/me/dashboard', next).catch(() => toast('error', 'Could not save layout'));
      }, 600);
    },
    [setDashboard]
  );

  const layout: Layout[] = useMemo(
    () =>
      config.widgets.map((id) => {
        const def = WIDGETS.find((w) => w.id === id)!;
        const l = config.layout.find((x) => x.i === id);
        return {
          i: id,
          x: l?.x ?? 0,
          y: l?.y ?? 0,
          w: Math.max(l?.w ?? def.min.w, def.min.w),
          h: Math.max(l?.h ?? def.min.h, def.min.h),
          minW: def.min.w,
          minH: def.min.h,
          static: false,
        };
      }),
    [config]
  );

  const onLayoutChange = useCallback(
    (next: Layout[]) => {
      if (!editing) return;
      persist({
        widgets: config.widgets,
        layout: next.map((l) => ({ i: l.i, x: l.x, y: l.y, w: l.w, h: l.h })),
      });
    },
    [editing, config.widgets, persist]
  );

  const addWidget = (id: string) => {
    if (config.widgets.includes(id)) return;
    const def = WIDGETS.find((w) => w.id === id)!;
    const maxY = Math.max(0, ...config.layout.map((l) => l.y + l.h));
    persist({
      widgets: [...config.widgets, id],
      layout: [...config.layout, { i: id, x: 0, y: maxY, w: Math.max(def.min.w, 5), h: Math.max(def.min.h, 10) }],
    });
  };

  const removeWidget = (id: string) => {
    persist({
      widgets: config.widgets.filter((w) => w !== id),
      layout: config.layout.filter((l) => l.i !== id),
    });
  };

  const available = WIDGETS.filter((w) => !config.widgets.includes(w.id));

  return (
    <div className={editing ? 'editing' : ''} style={{ padding: '10px 12px 24px' }}>
      <div className="row" style={{ marginBottom: 8, gap: 8 }}>
        <div className="grow" />
        {editing && available.length > 0 && (
          <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
            <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>Add widget:</span>
            {available.map((w) => (
              <button key={w.id} className="btn xs" onClick={() => addWidget(w.id)}>＋ {w.title}</button>
            ))}
          </div>
        )}
        {editing && (
          <button
            className="btn xs"
            onClick={() => {
              persist(DEFAULT);
              toast('info', 'Layout reset to default');
            }}
          >
            Reset layout
          </button>
        )}
        <button className={`btn xs ${editing ? 'primary' : ''}`} onClick={() => setEditing(!editing)}>
          {editing ? '✓ Done editing' : (<><Icon name="edit" size={11} /> Customize dashboard</>)}
        </button>
      </div>

      <Grid
        className="layout"
        layout={layout}
        cols={COLS}
        rowHeight={ROW_H}
        margin={[10, 10]}
        containerPadding={[0, 0]}
        isDraggable={editing}
        isResizable={editing}
        draggableHandle=".panel-head"
        onLayoutChange={onLayoutChange}
        useCSSTransforms
      >
        {config.widgets.map((id) => {
          const def = WIDGETS.find((w) => w.id === id);
          if (!def) return <div key={id} />;
          return (
            <div key={id} className="panel" style={{ position: 'relative' }}>
              <div className="panel-head">
                <span>{def.title}</span>
                {(def.id === 'chart' || def.id === 'ticket' || def.id === 'book' || def.id === 'trades') && (
                  <span style={{ color: 'var(--copper-50)', letterSpacing: 0, textTransform: 'none', fontWeight: 600 }}>· {symbol}</span>
                )}
                {def.sim && <span className="sim-note" title="Depth/print sizes are simulated around the real live price">simulated sizes</span>}
                <div className="grow" />
                {editing && (
                  <button className="widget-remove" style={{ position: 'static' }} onClick={() => removeWidget(id)} title="Remove widget">✕</button>
                )}
              </div>
              <div className="panel-body" style={{ overflow: id === 'chart' ? 'hidden' : 'auto' }}>
                {def.render(symbol)}
              </div>
            </div>
          );
        })}
      </Grid>
    </div>
  );
}
