import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconCheck, IconCopy, IconX } from './Icons.jsx';

// ---------- toasts ----------
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, kind = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.message}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- modal ----------
export function Modal({ title, onClose, children, footer, width }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Rendered on <body>: a blurred ancestor (the top bar) would otherwise clip the fixed overlay.
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={width ? { width: `min(${width}px, 100%)` } : undefined}>
        <div className="modal-head">
          <h3 style={{ fontSize: 20 }}>{title}</h3>
          {onClose && <button className="icon-btn" onClick={onClose} aria-label="Close"><IconX /></button>}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Confirm({ title, message, confirmLabel = 'Confirm', danger, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose} footer={<>
      <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
      <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } finally { setBusy(false); } }}>{confirmLabel}</button>
    </>}>
      <p className="text-2">{message}</p>
    </Modal>
  );
}

// ---------- copy ----------
export function CopyButton({ text, label, className = 'btn btn-sm btn-outline' }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      aria-label={label || 'Copy'}
    >
      {done ? <IconCheck size={16} /> : <IconCopy size={16} />}
      {label && <span>{done ? 'Copied' : label}</span>}
    </button>
  );
}

// ---------- code ----------
function highlight(code) {
  const esc = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.replace(
    /(\/\/[^\n]*|#[^\n{]*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(import|from|const|let|await|async|for|of|if|return|def|with|as|while|print|new|switch|case|break|curl)\b|\b(\d+(?:\.\d+)?)\b/gm,
    (m, com, str, kw, n) => (com ? `<span class="tok-com">${com}</span>` : str ? `<span class="tok-str">${str}</span>` : kw ? `<span class="tok-kw">${kw}</span>` : `<span class="tok-num">${n}</span>`),
  );
}

export function CodeBlock({ code, lang }) {
  return (
    <div className="code-block">
      {lang && <div className="code-head"><span className="muted" style={{ fontSize: 12 }}>{lang}</span><CopyButton text={code} className="icon-btn" /></div>}
      {!lang && <div className="copy"><CopyButton text={code} className="icon-btn" /></div>}
      <pre><code dangerouslySetInnerHTML={{ __html: highlight(code) }} /></pre>
    </div>
  );
}

/** Tabbed code samples: { cURL: '...', Python: '...' } */
export function CodeTabs({ samples }) {
  const langs = Object.keys(samples);
  const [lang, setLang] = useState(langs[0]);
  const current = samples[lang] ? lang : langs[0];
  return (
    <div className="stack-sm">
      <div className="pill-tabs">
        {langs.map((l) => <button key={l} className={l === current ? 'active' : ''} onClick={() => setLang(l)}>{l}</button>)}
      </div>
      <CodeBlock code={samples[current]} lang={current} />
    </div>
  );
}

export function JsonView({ data }) {
  const text = JSON.stringify(data, null, 2);
  const html = text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/g, (m, s, colon, lit, n) =>
      s ? (colon ? `<span class="tok-key">${s}</span>${colon}` : `<span class="tok-str">${s}</span>`) : lit ? `<span class="tok-kw">${lit}</span>` : `<span class="tok-num">${n}</span>`);
  return (
    <div style={{ position: 'relative' }}>
      <div style={{ position: 'absolute', top: 8, right: 8 }}><CopyButton text={text} className="icon-btn" /></div>
      <div className="json-view" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

export const Spinner = ({ size }) => <span className="spinner" style={size ? { width: size, height: size } : undefined} />;

export function Switch({ checked, onChange, label }) {
  return (
    <label className="switch" aria-label={label}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}

export function useAsync(fn, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const run = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fn();
      setState({ loading: false, data, error: null });
      return data;
    } catch (error) {
      setState({ loading: false, data: null, error });
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { run(); }, [run]);
  return { ...state, reload: run, setData: (data) => setState((s) => ({ ...s, data })) };
}
