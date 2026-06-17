import { useEffect, useRef, useState } from 'react';
import { fmtPrice } from '../lib/format';

/** Price that flashes olive/copper on up/down ticks. */
export default function PriceCell({ price, decimals }: { price: number | null | undefined; decimals: number }) {
  const prev = useRef<number | null>(null);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);

  useEffect(() => {
    if (price == null) return;
    if (prev.current != null && price !== prev.current) {
      setFlash(price > prev.current ? 'up' : 'down');
      const t = setTimeout(() => setFlash(null), 700);
      prev.current = price;
      return () => clearTimeout(t);
    }
    prev.current = price;
  }, [price]);

  return (
    <span className={`num ${flash ? (flash === 'up' ? 'flash-up' : 'flash-down') : ''}`} style={{ borderRadius: 4, padding: '1px 4px', margin: '-1px -4px' }}>
      {fmtPrice(price, decimals)}
    </span>
  );
}
