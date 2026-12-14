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

export function TopBar({ creatingSessions, theme, status, sessionCount, connectedCount, activeDownloads, onTheme, onNewSession, onManage, onServers, onDownloads, onExport, onCustom }) {
  const connected = status.status === 'connected';
  return <header className="topbar">
    <a className="brand" href="/">telegram-mtproto <span>/ client-pool</span></a>
    <div className="socket-state"><span>client:</span><b>{connected ? 'connected' : 'idle'}</b><i className={connected ? 'is-online' : ''}/></div>
    <div className="topbar-divider"/>
    <div className="pool-summary" aria-live="polite"><span>{connectedCount} / {sessionCount}</span><small>connected</small></div>
    <div className="topbar-actions">
      <Button icon="plus" tone="primary" disabled={creatingSessions} onClick={onNewSession}>New session</Button>
      <Button icon="download" title="Transfers" onClick={onDownloads}>Transfers{activeDownloads ? ` (${activeDownloads})` : ''}</Button>
      <Button icon="save" title="Chat export" onClick={onExport}>Chat export</Button>
      <Button icon="bolt" title="Custom requests" onClick={onCustom}>Custom requests</Button>
      <Button icon="activity" title="Servers" onClick={onServers}>Servers</Button>
      <Button icon="key" onClick={onManage}>Sessions</Button>
      <Button icon={theme === 'dark' ? 'sun' : 'moon'} onClick={onTheme}>{theme === 'dark' ? 'light' : 'dark'}</Button>
    </div>
  </header>;
}

export function ControlRail({ selectionConnected, busy, connectingAll, stoppingAll, canConnect, canStop, onConnect, onDisconnect, onSave }) {
  return <aside className="control-rail">
    <div className="rail-title">Client pool</div>
    <div className="rail-actions">
      <Button tone="success" onClick={onConnect} disabled={busy || !canConnect}>Connect all</Button>
      <Button tone="danger" onClick={onDisconnect} disabled={stoppingAll || (!connectingAll && (busy || !canStop))}>{stoppingAll ? 'Stopping…' : 'Stop all'}</Button>
      <span className="rail-separator"/>
      <Button title="Save the selected session locally" onClick={onSave} disabled={busy || !selectionConnected}>Save</Button>
    </div>
  </aside>;
}

function SessionCard({ session, selected, active, connected, connecting, connectionError, busy, onSelect, onConnect, onDisconnect, onAuthorize, onInfo, onDownload, onDelete }) {
  const loggedIn = session.authorization?.state === 'logged_in';
  const display = session.authorization?.display_name || session.authorization?.username || session.name;
  const profileIcon = { android: '🤖', windows: '▣', ios: '●', macos: '◆', web: '◇', php: '⌘' }[session.connection.client_type] || '⚙';
  return <article className={`client-card ${selected ? 'is-selected' : ''} ${active ? 'is-active' : ''}`} onClick={() => onSelect(session.name)}>
    <div className="client-card__top"><span className="client-number">#{shortId(session.name, 4, 3)}</span><span className={`state-badge ${connected ? 'is-online' : ''}`}>{connected ? 'connected' : connecting ? 'connecting' : 'idle'}</span></div>
    <strong className="client-name">{display}</strong>
    <span className="client-endpoint">{session.connection.host || 'Telegram'}:{session.connection.port} · dc {session.connection.dc}</span>
    <span className="client-profile">{profileIcon} {session.connection.device_model || session.connection.client_type || 'client'}</span>
    <div className="client-meta"><span className={loggedIn ? 'is-authorized' : ''}>{loggedIn ? `user ${session.authorization.user_id}` : 'anonymous'}</span><span>updated {formatAge(session.updated_at)} ago</span></div>
    <div className="client-key">init {session.connection.initialize ? 'on' : 'off'} · pfs {session.connection.pfs ? 'on' : 'off'}</div>
    {!connected && !connecting && connectionError && <p className="client-connection-error">{connectionError}</p>}
    <div className="client-card__actions">
      <button className="mini-button mini-button--green" disabled={busy || connecting} onClick={(e) => { e.stopPropagation(); (connected ? onDisconnect : onConnect)(session.name); }}>{connected ? 'stop' : connecting ? 'connecting' : 'connect'}</button>
      {!loggedIn && <button className="mini-button mini-button--amber" onClick={(e) => { e.stopPropagation(); onAuthorize(session); }}>authorize</button>}
      <button className="mini-button" onClick={(e) => { e.stopPropagation(); onInfo(session); }}>info</button>
      <button className="mini-button" disabled={!loggedIn} onClick={(e) => { e.stopPropagation(); onDownload(session.name); }}>download</button>
      <button className="mini-button mini-button--danger" disabled={busy || connecting} onClick={(e) => { e.stopPropagation(); onDelete(session.name); }}>delete</button>
    </div>
  </article>;
}

export function SessionPool({ creationProgress, sessions, warnings = [], selectedName, statuses, connecting, connectionErrors, busy, onSelect, onConnect, onDisconnect, onAuthorize, onInfo, onDownload, onDelete, onRefresh }) {
  const [query, setQuery] = useState('');
  const filtered = sessions.filter((session) => `${session.name} ${session.connection.host} ${session.authorization?.display_name || ''} ${session.authorization?.username || ''}`.toLowerCase().includes(query.toLowerCase()));
  return <section className="session-pool">
    <header className="panel-bar"><strong>Clients ({sessions.length})</strong><button onClick={onRefresh}><Icon name="refresh" size={13}/> refresh</button></header>
    {creationProgress && <div className="session-creation-progress" role="status">Creating sessions · {creationProgress.created} / {creationProgress.count}</div>}
    <label className="pool-search"><Icon name="search" size={13}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="filter clients"/></label>
    {warnings.length > 0 && <div className="session-warning"><strong>{warnings.length} session{warnings.length === 1 ? '' : 's'} could not be loaded</strong><span title={warnings.map((item) => `${item.name}: ${item.error}`).join('\n')}>Check ownership or invalid JSON</span></div>}
    <div className="client-list" tabIndex={0} role="region" aria-label="Client list">{filtered.length ? filtered.map((session) => <SessionCard key={session.name} session={session} selected={session.name === selectedName} active={statuses[session.name]?.status === 'connected'} connected={statuses[session.name]?.status === 'connected'} connecting={connecting[session.name]} connectionError={connectionErrors[session.name] || statuses[session.name]?.last_connection_error} busy={busy} onSelect={onSelect} onConnect={onConnect} onDisconnect={onDisconnect} onAuthorize={onAuthorize} onInfo={onInfo} onDownload={onDownload} onDelete={onDelete}/>) : <div className="empty-panel">No saved clients</div>}</div>
  </section>;
}

function eventLabel(event) { return (event.class || event.request_class)?.split('\\').pop() || event.kind || `constructor ${event.constructor ?? '—'}`; }
function sentConstructor(event) {
  const value = event.constructor;
  if (event.direction !== 'sent' || (typeof value !== 'number' && typeof value !== 'string')) return null;
  const number = Number(value);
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
export function EventConsole({ events, activeSession, onClear, onVisibleCount }) {
  const [autoScroll, setAutoScroll] = useState(true);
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
      <header className="log-toolbar"><strong>Log</strong><span className="log-client">{activeSession ? `active #${shortId(activeSession, 5, 3)}` : '— no active client —'}</span><button className="log-filter-button" onClick={() => setIgnoredOpen(true)}>ignored ({ignoredTypes.length})</button><label><input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)}/> auto-scroll</label><button className="log-clear-button" onClick={onClear}>clear</button></header>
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

function downloadResponse(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function RequestConsole({ connected, connectedCount, session, busy, onExecute }) {
  const [code, setCode] = useState(TL_SNIPPETS[0].code);
  const [snippetOpen, setSnippetOpen] = useState(false);
  const [loopActive, setLoopActive] = useState(false);
  const [target, setTarget] = useState('selected');
  const [resultsOpen, setResultsOpen] = useState(false);
  const canExecute = target === 'all' ? connectedCount > 0 : connected;
  useEffect(() => { setLoopActive(false); }, [connected, session, target]);
  const [intervalSeconds, setIntervalSeconds] = useState(5);
  const [result, setResult] = useState({ state: 'idle', text: 'ready' });
  const [viewResponse, setViewResponse] = useState(null);
  const executing = useRef(false);

  const execute = useCallback(async () => {
    if (!canExecute || executing.current) return false;
    executing.current = true; setResult({ state: 'running', text: 'sending…' });
    try {
      const response = await onExecute(code, target);
      if (response.results) {
        const failures = response.results.filter((item) => item.error).length;
        setResult({ state: failures ? 'error' : 'success', text: `${response.results.length - failures} succeeded · ${failures} failed`, clients: response.results });
        if (!loopActive) setResultsOpen(true);
      } else {
        const { response_base64, latency_ms, ...decoded } = response;
        const filename = `${decoded.request_class}-${Date.now()}`;
        setResult({
          state: 'success',
          text: `${decoded.response_class?.split('\\').pop() || 'OK'} · ${latency_ms} ms`,
          base64: response_base64,
          bytes: decoded.response_bytes,
          export: { decoded, base64: response_base64, filename },
        });
      }
    } catch (error) { setResult({ state: 'error', text: error.message, base64: error.responseBase64, bytes: error.responseBytes }); }
    finally { executing.current = false; }
    return true;
  }, [canExecute, code, loopActive, onExecute, target]);

  useEffect(() => {
    if (!loopActive || !canExecute) return undefined;
    let cancelled = false;
    let timer;
    const run = async () => {
      await execute();
      if (!cancelled) timer = window.setTimeout(run, Math.min(3600, Math.max(0.1, Number(intervalSeconds) || 0.1)) * 1000);
    };
    run();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [canExecute, execute, intervalSeconds, loopActive]);

  return <>
    <section className="request-console">
      <header className="request-toolbar"><span>Send to:</span><select aria-label="Send to" value={target} disabled={loopActive} onChange={(event) => setTarget(event.target.value)}><option value="selected">{session ? `Selected #${shortId(session, 5, 3)}` : 'Selected client'}</option><option value="all">All connected clients ({connectedCount})</option></select><span>every</span><input aria-label="Loop interval in seconds" type="number" min="0.1" step="0.1" max="3600" value={intervalSeconds} onChange={(e) => setIntervalSeconds(e.target.value)}/><span>s</span><Button tone={loopActive ? 'danger' : 'success'} onClick={() => setLoopActive((value) => !value)} disabled={!canExecute && !loopActive}>{loopActive ? '■ Stop loop' : '▶ Loop'}</Button>{loopActive && <span className="loop-indicator">running</span>}<div/><Button onClick={() => setSnippetOpen(true)}>▣ Snippets</Button><Button tone="primary" onClick={execute} disabled={!canExecute || busy}>Exec (Ctrl+Enter)</Button></header>
      <textarea value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); if (!busy) execute(); } }} spellCheck="false" aria-label="TL request code"/>
      <footer><span className={`request-state request-state--${result.state}`}>{result.state}</span><code>{result.text}</code>{result.bytes ? <Button icon="copy" onClick={() => navigator.clipboard.writeText(result.base64 || '')} disabled={!result.base64} title={result.base64 ? 'Raw server response (TL bytes, base64)' : 'Response too large to include'}>Copy raw base64 ({result.bytes.toLocaleString()} B)</Button> : null}{result.clients && <Button onClick={() => setResultsOpen(true)}>Client results</Button>}{result.export && <Button onClick={() => setViewResponse(result.export)}>View response</Button>}</footer>
    </section>
    <SnippetPicker open={snippetOpen} onClose={() => setSnippetOpen(false)} onUse={(snippet) => { setCode(snippet.code); setSnippetOpen(false); }}/>
    <ClientResults open={resultsOpen && Boolean(result.clients)} rows={result.clients || []} onClose={() => setResultsOpen(false)}/>
    <Modal open={viewResponse !== null} wide title="RPC response" onClose={() => setViewResponse(null)} actions={viewResponse && <>
      <Button onClick={() => downloadResponse(`${viewResponse.filename}.json`, JSON.stringify(viewResponse.decoded, null, 2), 'application/json')}>Download JSON</Button>
      <Button disabled={!viewResponse.base64} title={!viewResponse.base64 ? 'Raw TL export is limited to 8 MiB' : undefined} onClick={() => {
        const bytes = Uint8Array.from(atob(viewResponse.base64), (byte) => byte.charCodeAt(0));
        downloadResponse(`${viewResponse.filename}.bin`, bytes, 'application/octet-stream');
      }}>Download TL (.bin)</Button>
      <Button onClick={() => setViewResponse(null)}>Close</Button>
    </>}>
      {viewResponse && <JsonViewer response={viewResponse.decoded.response}/>}
    </Modal>
  </>;
}

function SnippetPicker({ open, onClose, onUse }) {
  const [query, setQuery] = useState(''); const [category, setCategory] = useState('All');
  const searchRef = useRef(null);
  const categories = useMemo(() => ['All', ...new Set(TL_SNIPPETS.map((item) => item.cat))], []);
  const normalized = query.trim().toLowerCase();
  const rows = TL_SNIPPETS.filter((item) => (category === 'All' || item.cat === category) && `${item.cat} ${item.name} ${item.desc} ${item.code}`.toLowerCase().includes(normalized));
  useEffect(() => { if (open) window.setTimeout(() => searchRef.current?.focus(), 0); }, [open]);
  return <Modal open={open} wide title="TL snippets" onClose={onClose} actions={<><span className="snippet-count">{rows.length} of {TL_SNIPPETS.length} methods</span><Button onClick={onClose}>Close</Button></>}><div className="snippet-tools"><label><Icon name="search" size={14}/><input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search method, description or code…"/>{query && <button aria-label="Clear search" onClick={() => setQuery('')}>×</button>}</label><select aria-label="Snippet category" value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((item) => <option key={item}>{item}</option>)}</select></div><div className="snippet-list">{rows.length ? rows.map((item) => <button key={`${item.cat}:${item.name}`} onClick={() => onUse(item)}><span>{item.cat}</span><strong>{item.name}</strong><small>{item.desc}</small></button>) : <div className="snippet-empty"><strong>No matching methods</strong><small>Try another search or category.</small></div>}</div></Modal>;
}

function ClientResults({ open, rows, onClose }) {
  const [query, setQuery] = useState('');
  const failures = rows.filter((item) => item.error).length;
  const filtered = rows.filter((item) => `${item.session} ${item.responseClass || ''} ${item.error || ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  const copy = () => navigator.clipboard.writeText(JSON.stringify(rows, null, 2));
  return <Modal open={open} wide title="Client results" onClose={onClose} actions={<><Button icon="copy" onClick={copy}>Copy JSON</Button><Button onClick={onClose}>Close</Button></>}>
    <div className="client-results-summary"><span><b>{rows.length - failures}</b> succeeded</span><span className={failures ? 'has-errors' : ''}><b>{failures}</b> failed</span><label><Icon name="search" size={13}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter session or error…"/></label></div>
    <div className="client-results"><div className="client-results__head"><span>Session</span><span>Status</span><span>Response / error</span><span>Latency</span></div>{filtered.length ? filtered.map(({ session: name, responseClass, latency, error }) => <div className="client-results__row" key={name}><code title={name}>{name}</code><span className={`result-badge ${error ? 'is-error' : 'is-success'}`}>{error ? 'failed' : 'success'}</span><span>{error || responseClass?.split('\\').pop() || 'OK'}</span><code>{error ? '—' : `${latency ?? '—'} ms`}</code></div>) : <div className="client-results__empty">No matching client results.</div>}</div>
  </Modal>;
}

export function MetricsBar({ status, eventCount }) {
  const [open, setOpen] = useState(false);
  const metrics = [
    ['uptime', status.status === 'connected' ? `${status.uptime_seconds || 0}s` : '—'], ['sequence', status.sequence ?? '—'], ['events', eventCount],
    ['salts', status.server_salt_count ?? '—'], ['pfs', status.pfs_enabled ? 'on' : 'off'], ['auth', status.authorization_state || '—'],
  ];
  return <section className={`metrics ${open ? 'is-open' : ''}`}><button className="metrics__header" onClick={() => setOpen(!open)}><span>{open ? '▼' : '▶'}</span><strong>Metrics — {status.saved_session ? `client #${shortId(status.saved_session, 5, 3)}` : 'none selected'}</strong><i>{status.endpoint || 'offline'}</i></button>{open && <div className="metrics__grid">{metrics.map(([label, value]) => <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>}</section>;
}

export function NewSessionModal({ open, defaults, servers, busy, onClose, onSubmit }) {
  const [form, setForm] = useState({ name: '', count: '1', ...defaults, ...PROFILE_PRESETS.android });
  const [serverIndex, setServerIndex] = useState('');
  useEffect(() => { if (open) { setForm({ name: '', count: '1', ...defaults, ...PROFILE_PRESETS.android }); setServerIndex(''); } }, [defaults, open]);
  const change = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const chooseServer = (value) => { setServerIndex(value); if (value === '') return; const server = servers[Number(value)]; if (!server) return; const dc = Number(server.name.match(/dc\s*(\d+)/i)?.[1] || form.dc); setForm((current) => ({ ...current, host: server.ip, port: server.port, dc })); };
  const count = Number(form.count);
  const validCount = Number.isSafeInteger(count) && count >= 1;
  const close = () => { if (!busy) onClose(); };
  return <Modal open={open} wide title="Create client session" onClose={close} actions={<><Button disabled={busy} onClick={close}>Cancel</Button><Button tone="primary" icon="plus" disabled={busy || !validCount} onClick={() => onSubmit({ ...form, count, name: sanitizeSessionAlias(form.name) })}>{count > 1 ? `Create ${count} sessions` : 'Create & connect'}</Button></>}><label className="field server-picker"><span>Server from config/servers.json</span><select value={serverIndex} onChange={(e) => chooseServer(e.target.value)}><option value="">Custom / default endpoint</option>{servers.map((server, index) => <option key={`${server.name}:${server.ip}:${server.port}`} value={index}>{server.name} — {server.ip}:{server.port}</option>)}</select></label><div className="profile-presets"><span>Client preset:</span>{Object.entries(PROFILE_PRESETS).map(([key, preset]) => <button key={key} className={form.client_type === key ? 'is-active' : ''} onClick={() => setForm((current) => ({ ...current, ...preset }))}>{key}</button>)}</div><div className="form-grid"><label className="field field--wide"><span>Number of sessions</span><input type="number" min="1" step="1" required disabled={busy} value={form.count} onChange={(e) => change('count', e.target.value)}/>{count > 1 && <small>Sessions are created concurrently and stay connected.</small>}</label>{count <= 1 && <label className="field field--wide"><span>Session name (optional)</span><input value={form.name} onChange={(e) => change('name', e.target.value)} onBlur={(e) => change('name', sanitizeSessionAlias(e.target.value))} placeholder="dev-account — leave blank to generate" maxLength={64} autoFocus/><small>Spaces and unsupported characters are converted automatically. Leave the name blank to generate an alias.</small></label>}<label className="field"><span>Host</span><input value={form.host} onChange={(e) => change('host', e.target.value)}/></label><label className="field"><span>Port</span><input type="number" value={form.port} onChange={(e) => change('port', Number(e.target.value))}/></label><label className="field"><span>DC</span><input type="number" value={form.dc} onChange={(e) => change('dc', Number(e.target.value))}/></label><label className="field"><span>Device model</span><input value={form.device_model} onChange={(e) => change('device_model', e.target.value)}/></label><label className="field"><span>System version</span><input value={form.system_version} onChange={(e) => change('system_version', e.target.value)}/></label><label className="field"><span>App version</span><input value={form.app_version} onChange={(e) => change('app_version', e.target.value)}/></label><label className="field"><span>Language code</span><input value={form.language_code} onChange={(e) => change('language_code', e.target.value)}/></label></div></Modal>;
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

export function SessionManager({ open, sessions, selectedName, statuses, connecting, busy, onClose, onSelect, onConnect, onAuthorize, onDelete, onDeleteAll }) {
  return <Modal open={open} wide title="Session files" onClose={onClose} actions={<><Button tone="danger" disabled={busy || !sessions.length || Object.values(connecting).some(Boolean)} onClick={onDeleteAll}>Delete all sessions</Button><Button onClick={onClose}>Close</Button></>}><div className="session-table"><div className="session-table__head"><span>Identity</span><span>Endpoint</span><span>Authorization</span><span>State</span><span/></div>{sessions.map((session) => { const online = statuses[session.name]?.status === 'connected'; const pending = connecting[session.name]; const logged = session.authorization?.state === 'logged_in'; return <div key={session.name} className={session.name === selectedName ? 'is-selected' : ''} onClick={() => onSelect(session.name)}><span><strong>{session.authorization?.display_name || session.name}</strong><small>{shortId(session.name)}</small></span><code>{session.connection.host || 'Telegram'}:{session.connection.port}</code><span className={`table-tag ${logged ? 'is-good' : ''}`}>{logged ? 'authorized' : 'anonymous'}</span><span className={`table-tag ${online ? 'is-live' : ''}`}>{online ? 'connected' : pending ? 'connecting' : 'saved'}</span><span className="table-actions"><button disabled={pending || online} onClick={(e) => { e.stopPropagation(); onConnect(session.name); }}>{online ? 'connected' : pending ? 'connecting' : 'connect'}</button>{!logged && <button onClick={(e) => { e.stopPropagation(); onAuthorize(session); }}>auth</button>}<button className="is-danger" disabled={busy || pending} onClick={(e) => { e.stopPropagation(); onDelete(session.name); }}>delete</button></span></div>; })}</div></Modal>;
}

export function SessionInfo({ session, status, onClose, onCopy }) {
  if (!session) return null;
  const rows = [['Session', session.name], ['Endpoint', `${session.connection.host}:${session.connection.port}`], ['DC', session.connection.dc], ['Client type', session.connection.client_type || 'android'], ['Device model', session.connection.device_model || 'Samsung Galaxy S24'], ['System', session.connection.system_version || 'Android 14'], ['App version', session.connection.app_version || 'MTProto Client 1.0'], ['initConnection', session.connection.initialize ? 'enabled' : 'disabled'], ['User', session.authorization?.display_name || session.authorization?.username || 'anonymous'], ['User ID', session.authorization?.user_id || '—'], ['PFS', session.connection.pfs ? 'enabled' : 'disabled'], ['Key state', session.has_state ? 'stored' : 'missing'], ['Created', new Date(session.created_at * 1000).toLocaleString()], ['Active session ID', status.saved_session === session.name ? status.session_id || '—' : '—']];
  return <Modal open title={`Session info — ${shortId(session.name)}`} onClose={onClose} actions={<><Button icon="copy" onClick={() => onCopy(rows)}>Copy</Button><Button onClick={onClose}>Close</Button></>}><div className="info-list">{rows.map(([label, value]) => <div key={label}><span>{label}</span><code>{value}</code></div>)}</div></Modal>;
}
