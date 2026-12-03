import { useEffect, useMemo, useRef, useState } from 'react';

const icons = {
  activity: <><path d="M3 12h4l2-7 4 14 2-7h6"/></>, bolt: <path d="m13 2-9 12h7l-1 8 9-12h-7z"/>,
  close: <><path d="m6 6 12 12M18 6 6 18"/></>, copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
  disconnect: <><path d="M12 2v10"/><path d="M6.3 5.3a8 8 0 1 0 11.4 0"/></>, info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></>,
  download: <><path d="M12 3v12m0 0 5-5m-5 5-5-5"/><path d="M5 20h14"/></>,
  key: <><circle cx="8" cy="15" r="4"/><path d="m11 12 8-8m-3 3 3 3"/></>, moon: <path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z"/>,
  plus: <path d="M12 5v14M5 12h14"/>, refresh: <><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></>,
  save: <><path d="M5 3h12l2 2v16H5z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/></>, search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></>,
  trash: <><path d="M4 7h16M9 7V4h6v3m3 0-1 14H7L6 7"/><path d="M10 11v6m4-6v6"/></>, user: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
};

export function Icon({ name, size = 15 }) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>; }
export function Button({ children, icon, tone = 'default', className = '', ...props }) { return <button type="button" className={`button button--${tone} ${className}`} {...props}>{icon && <Icon name={icon}/>}<span>{children}</span></button>; }

export function Modal({ open, title, children, actions, onClose, wide = false }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (open && !d?.open) d?.showModal(); if (!open && d?.open) d.close(); }, [open]);
  return <dialog ref={ref} className={`modal ${wide ? 'modal--wide' : ''}`} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}><div className="modal__surface"><header><strong>{title}</strong><button className="icon-button" onClick={onClose} aria-label="Close"><Icon name="close"/></button></header><div className="modal__body">{children}</div>{actions && <footer>{actions}</footer>}</div></dialog>;
}

function JsonNode({ name, value, initiallyOpen = false }) {
  const [expanded, setExpanded] = useState(initiallyOpen);
  const label = name === undefined ? null : <><span className="json-key">{name}</span>{': '}</>;
  if (value === null || typeof value !== 'object') {
    return <div>{label}<span className={`json-value--${value === null ? 'null' : typeof value}`}>{JSON.stringify(value)}</span></div>;
  }

  const array = Array.isArray(value);
  const count = array ? value.length : Object.keys(value).length;
  const shape = array ? '[ ]' : '{ }';
  return <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary>{label}{shape} <span className="json-count">{count} {array ? 'items' : 'keys'}</span></summary>
    {expanded && count > 0 && <div className="json-children">
      {Object.entries(value).map(([key, child]) => <JsonNode key={key} name={key} value={child}/>)}
    </div>}
  </details>;
}

export function JsonViewer({ response }) {
  const json = useMemo(() => JSON.stringify(response, null, 2), [response]);
  const [copyStatus, setCopyStatus] = useState('');
  const [showRaw, setShowRaw] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json);
      setCopyStatus('Copied');
    } catch {
      setShowRaw(true);
      setCopyStatus('Copy failed. Select and copy the raw JSON manually.');
    }
  };

  return <div className="difference-json">
    <div className="difference-json__actions">
      <Button icon="copy" onClick={copy}>Copy JSON</Button>
      <Button onClick={() => setShowRaw((value) => !value)}>{showRaw ? 'Tree view' : 'Raw JSON'}</Button>
      <span role="status">{copyStatus}</span>
    </div>
    {showRaw ? <pre>{json}</pre> : <div className="json-tree"><JsonNode value={response} initiallyOpen/></div>}
  </div>;
}

export function formatAge(epoch) { if (!epoch) return '—'; const s = Math.max(0, Math.floor(Date.now() / 1000) - Number(epoch)); if (s < 60) return `${s}s`; if (s < 3600) return `${Math.floor(s / 60)}m`; if (s < 86400) return `${Math.floor(s / 3600)}h`; return `${Math.floor(s / 86400)}d`; }
export function shortId(value, head = 7, tail = 5) { const t = String(value ?? ''); return t.length > head + tail + 2 ? `${t.slice(0, head)}…${t.slice(-tail)}` : t || '—'; }
