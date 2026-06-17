import { useUI } from '../store';

export default function Toasts() {
  const toasts = useUI((s) => s.toasts);
  const dismiss = useUI((s) => s.dismissToast);
  if (toasts.length === 0) return null;
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind === 'success' ? 'success' : t.kind === 'error' ? 'error' : ''}`} onClick={() => dismiss(t.id)} role="status">
          <div className="t-title">{t.title}</div>
          {t.msg && <div className="t-msg">{t.msg}</div>}
        </div>
      ))}
    </div>
  );
}
