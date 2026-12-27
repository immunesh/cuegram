export const usd = (n, digits) => {
  const v = Number(n) || 0;
  const d = digits ?? (Math.abs(v) < 1 && v !== 0 ? 4 : 2);
  return `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
};

export const num = (n, d = 0) => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

export const duration = (sec) => {
  const s = Number(sec) || 0;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${Math.round(s % 60)}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};

export const timestamp = (sec) => {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;
};

export const dateTime = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
export const date = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

export const ago = (iso) => {
  if (!iso) return 'Never';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

export const ENDPOINT_LABEL = {
  listen: 'Speech to Text (pre-recorded)',
  'listen-stream': 'Speech to Text (streaming)',
  speak: 'Text to Speech',
  read: 'Text Intelligence',
  agent: 'Voice Agent',
};

export const SPEAKER_COLORS = ['var(--spk-0)', 'var(--spk-1)', 'var(--spk-2)', 'var(--spk-3)', 'var(--spk-4)'];
