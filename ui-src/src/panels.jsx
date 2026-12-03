import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Icon, JsonViewer, Modal, formatAge, shortId } from './components.jsx';
import { TL_SNIPPETS } from './snippets.js';

const PROFILE_PRESETS = {
  android: { client_type: 'android', device_model: 'Samsung Galaxy S24', system_version: 'Android 14', app_version: 'MTProto Client 1.0', language_code: 'fa' },
  windows: { client_type: 'windows', device_model: 'Desktop', system_version: 'Windows 11', app_version: 'MTProto Client 1.0', language_code: 'fa' },
  ios: { client_type: 'ios', device_model: 'iPhone 15 Pro', system_version: 'iOS 18', app_version: 'MTProto Client 1.0', language_code: 'fa' },
  macos: { client_type: 'macos', device_model: 'MacBook Pro', system_version: 'macOS 15', app_version: 'MTProto Client 1.0', language_code: 'fa' },
  web: { client_type: 'web', device_model: 'Chrome', system_version: 'Web', app_version: 'MTProto Client 1.0', language_code: 'fa' },
  php: { client_type: 'php', device_model: 'PHP MTProto Client', system_version: 'PHP 8.2 + Swoole', app_version: '0.1.0-dev', language_code: 'en' },
};

function sanitizeSessionAlias(value) {
  return value.trim().replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 64);
}

export function TopBar({ theme, status, sessionCount, activeDownloads, onTheme, onNewSession, onManage, onServers, onDownloads, onExport, onCustom }) {
  const connected = status.status === 'connected';
  return <header className="topbar">
    <a className="brand" href="/">telegram-mtproto <span>/ client-pool</span></a>
    <div className="socket-state"><span>client:</span><b>{connected ? 'connected' : 'idle'}</b><i className={connected ? 'is-online' : ''}/></div>
    <div className="topbar-divider"/>
    <div className="pool-summary"><span>{sessionCount}</span><small>saved sessions</small></div>
    <div className="topbar-actions">
      <Button icon="plus" tone="primary" onClick={onNewSession}>New session</Button>
      <Button icon="download" onClick={onDownloads}>Transfers{activeDownloads ? ` (${activeDownloads})` : ''}</Button>
      <Button icon="save" onClick={onExport}>Chat export</Button>
      <Button icon="bolt" onClick={onCustom}>Custom requests</Button>
      <Button icon="activity" onClick={onServers}>Servers</Button>
      <Button icon="key" onClick={onManage}>Sessions</Button>
      <Button icon={theme === 'dark' ? 'sun' : 'moon'} onClick={onTheme}>{theme === 'dark' ? 'light' : 'dark'}</Button>
    </div>
  </header>;
}

export function ControlRail({ connected, busy, hasSelection, onConnect, onDisconnect, onSave, onClear, onNewSession }) {
  return <aside className="control-rail">
    <div className="rail-title"><span>Active</span><span>client</span></div>
    <div className="rail-actions">
      <Button tone="success" onClick={onConnect} disabled={busy || !hasSelection || connected}>Connect</Button>
      <Button tone="danger" onClick={onDisconnect} disabled={busy || !connected}>Stop</Button>
      <span className="rail-separator"/>
      <Button icon="save" onClick={onSave} disabled={busy || !connected}>Save</Button>
      <Button icon="activity" onClick={onClear}>Clear log</Button>
      <span className="rail-separator"/>
      <Button icon="plus" onClick={onNewSession}>New sess</Button>
    </div>
  </aside>;
}

function SessionCard({ session, selected, active, connected, busy, onSelect, onConnect, onAuthorize, onInfo, onDownload, onDelete }) {
  const loggedIn = session.authorization?.state === 'logged_in';
  const display = session.authorization?.display_name || session.authorization?.username || session.name;
  return <article className={`client-card ${selected ? 'is-selected' : ''} ${active ? 'is-active' : ''}`} onClick={() => onSelect(session.name)}>
    <div className="client-card__top"><span className="client-number">#{shortId(session.name, 4, 3)}</span><span className={`state-badge ${active && connected ? 'is-online' : ''}`}>{active && connected ? 'connected' : 'idle'}</span></div>
    <strong className="client-name">{display}</strong>
    <span className="client-endpoint">{session.connection.host}:{session.connection.port} · dc {session.connection.dc}</span>
    <span className="client-profile">{session.connection.client_type || 'android'} · init {session.connection.initialize ? 'on' : 'off'} · pfs {session.connection.pfs ? 'on' : 'off'}</span>
    <div className="client-meta"><span className={loggedIn ? 'is-authorized' : ''}>{loggedIn ? `user ${session.authorization.user_id}` : 'anonymous'}</span><span>updated {formatAge(session.updated_at)} ago</span></div>
    <div className="client-key">session <code>{shortId(session.name)}</code></div>
    <div className="client-card__actions">
      <button className="mini-button mini-button--green" disabled={busy || (active && connected)} onClick={(e) => { e.stopPropagation(); onConnect(session.name); }}>connect</button>
      {!loggedIn && <button className="mini-button mini-button--amber" onClick={(e) => { e.stopPropagation(); onAuthorize(session); }}>authorize</button>}
      <button className="mini-button" onClick={(e) => { e.stopPropagation(); onInfo(session); }}>info</button>
      <button className="mini-button" disabled={!loggedIn} onClick={(e) => { e.stopPropagation(); onDownload(session.name); }}>download</button>
      <button className="mini-button mini-button--danger" disabled={busy} onClick={(e) => { e.stopPropagation(); onDelete(session.name); }}>delete</button>
    </div>
  </article>;
}

export function SessionPool({ sessions, warnings = [], selectedName, status, busy, onSelect, onConnect, onAuthorize, onInfo, onDownload, onDelete, onRefresh }) {
  const [query, setQuery] = useState('');
  const filtered = sessions.filter((session) => `${session.name} ${session.connection.host} ${session.authorization?.display_name || ''} ${session.authorization?.username || ''}`.toLowerCase().includes(query.toLowerCase()));
  return <section className="session-pool">
    <header className="panel-bar"><strong>Clients ({sessions.length})</strong><button onClick={onRefresh}><Icon name="refresh" size={13}/> refresh</button></header>
    <label className="pool-search"><Icon name="search" size={13}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="filter clients"/></label>
    {warnings.length > 0 && <div className="session-warning"><strong>{warnings.length} session{warnings.length === 1 ? '' : 's'} could not be loaded</strong><span title={warnings.map((item) => `${item.name}: ${item.error}`).join('\n')}>Check ownership or invalid JSON</span></div>}
    <div className="client-list">{filtered.length ? filtered.map((session) => <SessionCard key={session.name} session={session} selected={session.name === selectedName} active={session.name === status.saved_session} connected={status.status === 'connected'} busy={busy} onSelect={onSelect} onConnect={onConnect} onAuthorize={onAuthorize} onInfo={onInfo} onDownload={onDownload} onDelete={onDelete}/>) : <div className="empty-panel">No saved clients</div>}</div>
  </section>;
}

function eventLabel(event) { return (event.class || event.request_class)?.split('\\').pop() || event.kind || `constructor ${event.constructor ?? '—'}`; }
function sentConstructor(event) {
  const value = event.constructor;
  if (event.direction !== 'sent' || (typeof value !== 'number' && typeof value !== 'string')) return null;
  const number = typeof value === 'string' ? Number.parseInt(value, 16) : value;
  if (!Number.isInteger(number)) return null;
  const unsigned = number >>> 0;
  return `0x${unsigned.toString(16).padStart(8, '0')} · ${unsigned}`;
}

const IGNORED_LOG_TYPES_KEY = 'telegram-pool-ignored-log-types-v1';
function eventFilterKey(event) {
  const identity = event.class || event.request_class ? `class:${event.class || event.request_class}` : event.kind ? `kind:${event.kind}` : `constructor:${event.constructor ?? 'unknown'}`;
  return `${event.direction || 'unknown'}:${identity}`;
}
function loadIgnoredLogTypes() {
  try {
    const saved = JSON.parse(localStorage.getItem(IGNORED_LOG_TYPES_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter((item) => item && typeof item.key === 'string' && typeof item.label === 'string') : [];
  } catch { return []; }
}
export function EventConsole({ events, selectedSession, onClear, onVisibleCount }) {
  const [autoScroll, setAutoScroll] = useState(false);
  const [expanded, setExpanded] = useState(null);
  const [jsonEvent, setJsonEvent] = useState(null);
  const [ignoredOpen, setIgnoredOpen] = useState(false);
  const [ignoredTypes, setIgnoredTypes] = useState(loadIgnoredLogTypes);
  const body = useRef(null);
  const ignoredKeys = useMemo(() => new Set(ignoredTypes.map((item) => item.key)), [ignoredTypes]);
  const visibleEvents = useMemo(() => events.filter((event) => !ignoredKeys.has(eventFilterKey(event))), [events, ignoredKeys]);
  useEffect(() => { localStorage.setItem(IGNORED_LOG_TYPES_KEY, JSON.stringify(ignoredTypes)); }, [ignoredTypes]);
  useEffect(() => { onVisibleCount?.(visibleEvents.length); }, [onVisibleCount, visibleEvents.length]);
  useEffect(() => { if (autoScroll && body.current) body.current.scrollTop = body.current.scrollHeight; }, [autoScroll, visibleEvents]);
  const ignore = (event) => {
    const key = eventFilterKey(event);
    const direction = event.direction === 'received' ? 'IN' : event.direction === 'sent' ? 'OUT' : String(event.direction || 'EVENT').toUpperCase();
    setIgnoredTypes((current) => current.some((item) => item.key === key) ? current : [...current, { key, label: `${direction} · ${eventLabel(event)}` }]);
    if (expanded === event.id) setExpanded(null);
  };
  const restore = (key) => setIgnoredTypes((current) => current.filter((item) => item.key !== key));
  return <>
    <section className="event-console">
      <header className="log-toolbar"><strong>Log</strong><span className="log-client">{selectedSession ? `client #${shortId(selectedSession, 5, 3)}` : '— select client —'}</span><button className="log-filter-button" onClick={() => setIgnoredOpen(true)}>ignored ({ignoredTypes.length})</button><label><input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)}/> auto-scroll</label><button className="log-clear-button" onClick={onClear}>clear</button></header>
      <div className="log-body" ref={body}>{visibleEvents.length ? visibleEvents.map((event) => { const incoming = event.direction === 'received'; const constructor = sentConstructor(event); const open = expanded === event.id; const failed = event.status === 'error' || Boolean(event.error); return <div key={event.id} className={`log-row ${open ? 'is-expanded' : ''} ${failed ? 'is-error' : ''}`}><div className="log-row__header"><button className="log-row__main" aria-expanded={open} onClick={() => setExpanded(open ? null : event.id)}><span className="log-arrow">›</span><time>{event.time}</time><i className={failed ? 'dir-error' : incoming ? 'dir-in' : 'dir-out'}>{failed ? 'ERR' : incoming ? 'IN' : 'OUT'}</i><span className="log-event-summary"><strong>{eventLabel(event)}</strong>{constructor && <code className="log-constructor" title={constructor}>{constructor}</code>}{failed && <em title={event.error}>{event.error}</em>}</span><small>{event.bytes ? `${event.bytes}b` : ''}</small></button>
        <div className="log-row__actions">
          <button type="button" className="log-row__json" onClick={() => setJsonEvent(event)}>View JSON</button>
          <button type="button" className="log-row__ignore" title={`Hide future ${eventLabel(event)} entries`} onClick={() => ignore(event)}>Ignore</button>
        </div></div>{open && <pre>{JSON.stringify(event, null, 2)}</pre>}</div>; }) : <div className="log-empty"><span>_</span><strong>{events.length ? 'All protocol events are ignored' : 'No protocol events'}</strong><p>{events.length ? 'Open the ignored list to restore hidden request types.' : 'Connect a saved session to start the live transport log.'}</p></div>}</div>
    </section>
    <Modal open={Boolean(jsonEvent)} wide title={jsonEvent ? `Event JSON · ${eventLabel(jsonEvent)}` : 'Event JSON'} onClose={() => setJsonEvent(null)}>
      {jsonEvent && <JsonViewer key={jsonEvent.id} response={jsonEvent}/>}
    </Modal>
    <Modal open={ignoredOpen} title="Ignored log types" onClose={() => setIgnoredOpen(false)} actions={<><Button tone="danger" disabled={!ignoredTypes.length} onClick={() => setIgnoredTypes([])}>Restore all</Button><Button onClick={() => setIgnoredOpen(false)}>Close</Button></>}><div className="ignored-log-list">{ignoredTypes.length ? ignoredTypes.map((item) => <div key={item.key}><span><strong>{item.label}</strong><code>{item.key}</code></span><button onClick={() => restore(item.key)}>restore</button></div>) : <div className="ignored-log-empty">No request or event types are ignored.</div>}</div></Modal>
  </>;
}

export function RequestConsole({ connected, busy, onExecute }) {
  const [code, setCode] = useState(TL_SNIPPETS[0].code);
  const [snippetOpen, setSnippetOpen] = useState(false);
  const [loop, setLoop] = useState(false);
  const [intervalSeconds, setIntervalSeconds] = useState(5);
  const [result, setResult] = useState({ state: 'idle', text: 'ready' });
  const executing = useRef(false);

  const execute = useCallback(async () => {
    if (!connected || executing.current) return;
    executing.current = true; setResult({ state: 'running', text: 'sending…' });
    try {
      const response = await onExecute(code);
      setResult({ state: 'success', text: `${response.response_class?.split('\\').pop() || 'OK'} · ${response.latency_ms} ms`, base64: response.response_base64, bytes: response.response_bytes });
    } catch (error) { setResult({ state: 'error', text: error.message, base64: error.responseBase64, bytes: error.responseBytes }); }
    finally { executing.current = false; }
  }, [code, connected, onExecute]);

  useEffect(() => {
    if (!loop || !connected) return undefined;
    execute();
    const timer = window.setInterval(execute, Math.max(1, intervalSeconds) * 1000);
    return () => window.clearInterval(timer);
  }, [connected, execute, intervalSeconds, loop]);

  return <>
    <section className="request-console">
      <header className="request-toolbar"><span>Send to:</span><b>selected client</b><span>every</span><input type="number" min="1" max="3600" value={intervalSeconds} onChange={(e) => setIntervalSeconds(Number(e.target.value))}/><span>s</span><Button tone={loop ? 'danger' : 'success'} onClick={() => setLoop(!loop)} disabled={!connected}>{loop ? '■ Stop loop' : '▶ Loop'}</Button><div/><Button onClick={() => setSnippetOpen(true)}>▣ Snippets</Button><Button tone="primary" onClick={execute} disabled={!connected || busy}>Exec (Ctrl+Enter)</Button></header>
      <textarea value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); execute(); } }} spellCheck="false" aria-label="Telegram TL request JSON"/>
      <footer><span className={`request-state request-state--${result.state}`}>{result.state}</span><code>{result.text}</code>{result.bytes ? <Button icon="copy" onClick={() => navigator.clipboard.writeText(result.base64 || '')} disabled={!result.base64} title={result.base64 ? 'Raw server response (TL bytes, base64)' : 'Response too large to include'}>Copy raw base64 ({result.bytes.toLocaleString()} B)</Button> : null}</footer>
    </section>
    <SnippetPicker open={snippetOpen} onClose={() => setSnippetOpen(false)} onUse={(snippet) => { setCode(snippet.code); setSnippetOpen(false); }}/>
  </>;
}

function SnippetPicker({ open, onClose, onUse }) {
  const [query, setQuery] = useState(''); const [category, setCategory] = useState('All');
  const categories = useMemo(() => ['All', ...new Set(TL_SNIPPETS.map((item) => item.cat))], []);
  const rows = TL_SNIPPETS.filter((item) => (category === 'All' || item.cat === category) && `${item.name} ${item.desc}`.toLowerCase().includes(query.toLowerCase()));
  return <Modal open={open} wide title="TL snippets" onClose={onClose} actions={<Button onClick={onClose}>Close</Button>}><div className="snippet-tools"><label><Icon name="search" size={13}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="filter methods"/></label><div>{categories.map((item) => <button key={item} className={item === category ? 'is-active' : ''} onClick={() => setCategory(item)}>{item}</button>)}</div></div><div className="snippet-list">{rows.map((item) => <button key={`${item.cat}:${item.name}`} onClick={() => onUse(item)}><span>{item.cat}</span><strong>{item.name}</strong><small>{item.desc}</small></button>)}</div></Modal>;
}

export function MetricsBar({ status, eventCount }) {
  const [open, setOpen] = useState(true);
  const metrics = [
    ['uptime', status.status === 'connected' ? `${status.uptime_seconds || 0}s` : '—'], ['sequence', status.sequence ?? '—'], ['events', eventCount],
    ['salts', status.server_salt_count ?? '—'], ['pfs', status.pfs_enabled ? 'on' : 'off'], ['auth', status.authorization_state || '—'],
  ];
  return <section className={`metrics ${open ? 'is-open' : ''}`}><button className="metrics__header" onClick={() => setOpen(!open)}><span>{open ? '▼' : '▶'}</span><strong>Metrics — {status.saved_session ? `client #${shortId(status.saved_session, 5, 3)}` : 'none selected'}</strong><i>{status.endpoint || 'offline'}</i></button>{open && <div className="metrics__grid">{metrics.map(([label, value]) => <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>}</section>;
}

export function NewSessionModal({ open, defaults, servers, busy, onClose, onSubmit }) {
  const [form, setForm] = useState({ name: '', ...defaults, ...PROFILE_PRESETS.android });
  const [serverIndex, setServerIndex] = useState('');
  useEffect(() => { if (open) { setForm({ name: '', ...defaults, ...PROFILE_PRESETS.android }); setServerIndex(''); } }, [defaults, open]);
  const change = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const chooseServer = (value) => { setServerIndex(value); if (value === '') return; const server = servers[Number(value)]; if (!server) return; const dc = Number(server.name.match(/dc\s*(\d+)/i)?.[1] || form.dc); setForm((current) => ({ ...current, host: server.ip, port: server.port, dc })); };
  return <Modal open={open} wide title="Create client session" onClose={onClose} actions={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" icon="plus" disabled={busy} onClick={() => onSubmit({ ...form, name: sanitizeSessionAlias(form.name) })}>Create & connect</Button></>}><label className="field server-picker"><span>Server from config/servers.json</span><select value={serverIndex} onChange={(e) => chooseServer(e.target.value)}><option value="">Custom / default endpoint</option>{servers.map((server, index) => <option key={`${server.name}:${server.ip}:${server.port}`} value={index}>{server.name} — {server.ip}:{server.port}</option>)}</select></label><div className="profile-presets"><span>Client preset:</span>{Object.entries(PROFILE_PRESETS).map(([key, preset]) => <button key={key} className={form.client_type === key ? 'is-active' : ''} onClick={() => setForm((current) => ({ ...current, ...preset }))}>{key}</button>)}</div><div className="form-grid"><label className="field field--wide"><span>Session name (optional)</span><input value={form.name} onChange={(e) => change('name', e.target.value)} onBlur={(e) => change('name', sanitizeSessionAlias(e.target.value))} placeholder="dev-account — leave blank to generate" maxLength={64} autoFocus/><small>Spaces and unsupported characters are converted automatically. Leave the name blank to generate an alias.</small></label><label className="field"><span>Host</span><input value={form.host} onChange={(e) => change('host', e.target.value)}/></label><label className="field"><span>Port</span><input type="number" value={form.port} onChange={(e) => change('port', Number(e.target.value))}/></label><label className="field"><span>DC</span><input type="number" value={form.dc} onChange={(e) => change('dc', Number(e.target.value))}/></label><label className="field"><span>Device model</span><input value={form.device_model} onChange={(e) => change('device_model', e.target.value)}/></label><label className="field"><span>System version</span><input value={form.system_version} onChange={(e) => change('system_version', e.target.value)}/></label><label className="field"><span>App version</span><input value={form.app_version} onChange={(e) => change('app_version', e.target.value)}/></label><label className="field"><span>Language code</span><input value={form.language_code} onChange={(e) => change('language_code', e.target.value)}/></label></div></Modal>;
}

export function ServerManager({ open, servers, busy, onClose, onSave }) {
  const [rows, setRows] = useState(servers);
  useEffect(() => { if (open) setRows(servers.map((server) => ({ ...server }))); }, [open, servers]);
  const change = (index, key, value) => setRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, [key]: value } : row));
  return <Modal open={open} wide title="Server list — config/servers.json" onClose={onClose} actions={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" icon="save" disabled={busy || !rows.length} onClick={() => onSave(rows)}>Save JSON</Button></>}><div className="server-manager"><div className="server-manager__head"><span>Name</span><span>IP / Host</span><span>Port</span><span/></div>{rows.map((server, index) => <div key={index}><input value={server.name} onChange={(e) => change(index, 'name', e.target.value)} placeholder="Master G-dc1"/><input value={server.ip} onChange={(e) => change(index, 'ip', e.target.value)} placeholder="2.189.58.85"/><input type="number" value={server.port} onChange={(e) => change(index, 'port', Number(e.target.value))}/><button onClick={() => setRows((current) => current.filter((_, rowIndex) => rowIndex !== index))}>remove</button></div>)}<button className="server-add" onClick={() => setRows((current) => [...current, { name: 'New server', ip: '127.0.0.1', port: 443 }])}>+ Add server</button></div></Modal>;
}

export function AuthorizeModal({ session, busy, onClose, onSendCode, onSignIn, onPassword }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState('phone');
  useEffect(() => { setPhone(''); setCode(''); setPassword(''); setStep('phone'); }, [session]);
  return <Modal open={Boolean(session)} title={`Authorize — ${session?.name || ''}`} onClose={onClose} actions={<Button onClick={onClose}>Close</Button>}>
    <div className="auth-flow">
      <label className="field"><span>Phone number</span><div className="inline-field">
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+98…" disabled={step !== 'phone'}/>
        <Button tone="primary" disabled={busy || !phone || step !== 'phone'} onClick={async () => {
          try { const result = await onSendCode(session.name, phone); if (!result.status) setStep('code'); } catch { /* reported by App */ }
        }}>Send code</Button>
      </div></label>
      {step === 'code' && <label className="field"><span>Verification code</span><div className="inline-field">
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="12345" autoFocus/>
        <Button tone="success" disabled={busy || !code} onClick={async () => {
          const result = await onSignIn(session.name, code);
          if (result?.password_required) { setCode(''); setStep('password'); }
        }}>Sign in</Button>
      </div></label>}
      {step === 'password' && <label className="field"><span>Two-step verification password</span><div className="inline-field">
        <input type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} autoFocus/>
        <Button tone="success" disabled={busy || !password} onClick={() => onPassword(session.name, password)}>Verify password</Button>
      </div></label>}
    </div>
  </Modal>;
}

export function SessionManager({ open, sessions, selectedName, status, busy, onClose, onSelect, onConnect, onAuthorize, onDelete }) {
  return <Modal open={open} wide title="Session files" onClose={onClose} actions={<Button onClick={onClose}>Close</Button>}><div className="session-table"><div className="session-table__head"><span>Identity</span><span>Endpoint</span><span>Authorization</span><span>State</span><span/></div>{sessions.map((session) => { const active = status.saved_session === session.name; const logged = session.authorization?.state === 'logged_in'; return <div key={session.name} className={session.name === selectedName ? 'is-selected' : ''} onClick={() => onSelect(session.name)}><span><strong>{session.authorization?.display_name || session.name}</strong><small>{shortId(session.name)}</small></span><code>{session.connection.host}:{session.connection.port}</code><span className={`table-tag ${logged ? 'is-good' : ''}`}>{logged ? 'authorized' : 'anonymous'}</span><span className={`table-tag ${active && status.status === 'connected' ? 'is-live' : ''}`}>{active && status.status === 'connected' ? 'connected' : 'saved'}</span><span className="table-actions"><button disabled={busy || (active && status.status === 'connected')} onClick={(e) => { e.stopPropagation(); onConnect(session.name); }}>connect</button>{!logged && <button onClick={(e) => { e.stopPropagation(); onAuthorize(session); }}>auth</button>}<button className="is-danger" onClick={(e) => { e.stopPropagation(); onDelete(session.name); }}>delete</button></span></div>; })}</div></Modal>;
}

export function SessionInfo({ session, status, onClose, onCopy }) {
  if (!session) return null;
  const rows = [['Session', session.name], ['Endpoint', `${session.connection.host}:${session.connection.port}`], ['DC', session.connection.dc], ['Client type', session.connection.client_type || 'android'], ['Device model', session.connection.device_model || 'Samsung Galaxy S24'], ['System', session.connection.system_version || 'Android 14'], ['App version', session.connection.app_version || 'MTProto Client 1.0'], ['initConnection', session.connection.initialize ? 'enabled' : 'disabled'], ['User', session.authorization?.display_name || session.authorization?.username || 'anonymous'], ['User ID', session.authorization?.user_id || '—'], ['PFS', session.connection.pfs ? 'enabled' : 'disabled'], ['Key state', session.has_state ? 'stored' : 'missing'], ['Created', new Date(session.created_at * 1000).toLocaleString()], ['Active session ID', status.saved_session === session.name ? status.session_id || '—' : '—']];
  return <Modal open title={`Session info — ${shortId(session.name)}`} onClose={onClose} actions={<><Button icon="copy" onClick={() => onCopy(rows)}>Copy</Button><Button onClick={onClose}>Close</Button></>}><div className="info-list">{rows.map(([label, value]) => <div key={label}><span>{label}</span><code>{value}</code></div>)}</div></Modal>;
}
