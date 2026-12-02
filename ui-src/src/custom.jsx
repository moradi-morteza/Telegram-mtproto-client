import { useMemo, useState } from 'react';
import { api } from './api.js';
import { Button, Icon } from './components.jsx';

const REQUESTS = [
  { id: 'groups', title: 'All groups', desc: 'Basic groups and supergroups the account is a member of', kind: 'groups' },
  { id: 'channels', title: 'All channels', desc: 'Broadcast channels the account is a member of', kind: 'channels' },
];

const TYPE_LABEL = { group: 'Group', supergroup: 'Supergroup', channel: 'Channel' };
const date = (epoch) => (epoch ? new Date(epoch * 1000).toLocaleString() : '—');
const chatKey = (row) => `${row.type}-${row.channel_id ?? row.id}`;

function RawBase64({ label, base64, bytes }) {
  const [copied, setCopied] = useState(false);
  if (!bytes) return null;
  const copy = async () => { await navigator.clipboard.writeText(base64); setCopied(true); window.setTimeout(() => setCopied(false), 1400); };
  return <div className="raw-b64">
    <div><b>{label}</b><span>{bytes.toLocaleString()} bytes · TL constructor first, gzip already removed</span><Button icon="copy" onClick={copy} disabled={!base64}>{copied ? 'Copied' : 'Copy base64'}</Button></div>
    {base64 ? <textarea readOnly value={base64} spellCheck="false" onFocus={(e) => e.target.select()}/> : <small>Response is larger than the 8 MiB limit.</small>}
  </div>;
}

function Badge({ tone = 'default', children }) { return <span className={`chat-badge chat-badge--${tone}`}>{children}</span>; }

function CopyValue({ value, label }) {
  const [copied, setCopied] = useState(false);
  if (value === null || value === undefined || value === '') return <span className="chat-copy-value is-empty">—</span>;
  const copy = async () => {
    await navigator.clipboard.writeText(String(value));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };
  return <span className="chat-copy-value"><code title={String(value)}>{value}</code><button type="button" onClick={copy} title={`Copy ${label}`} aria-label={`Copy ${label}`}><Icon name="copy" size={12}/>{copied ? 'copied' : 'copy'}</button></span>;
}

function ChatTable({ result, selected, onSelect }) {
  const [query, setQuery] = useState('');
  const rows = useMemo(() => {
    const text = query.trim().toLowerCase();
    return result.items.filter((row) => !text || `${row.title} ${row.username ?? ''} ${row.channel_id ?? row.id} ${row.access_hash ?? ''}`.toLowerCase().includes(text));
  }, [result, query]);
  return <div className="chat-result">
    <div className="chat-result__bar">
      <strong>{result.total.toLocaleString()}</strong><span>found · {result.pages} page{result.pages === 1 ? '' : 's'} · {result.latency_ms} ms</span>
      <label className="chat-search"><Icon name="search" size={13}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, username, ID or hash"/></label>
    </div>
    <div className="chat-table" role="table">
      <div className="chat-table__head" role="row"><span>Title</span><span>Type</span><span>ID</span><span>Access hash</span><span>PTS</span><span>Members</span><span>Last message</span><span>Status</span><span>Difference</span></div>
      {rows.map((row) => <div className="chat-table__row" role="row" key={chatKey(row)}>
        <span className="chat-title"><b title={row.title}>{row.title || '(no title)'}</b>{row.username && <small>@{row.username}</small>}</span>
        <span><Badge tone={row.type}>{TYPE_LABEL[row.type]}</Badge></span>
        <CopyValue value={row.channel_id ?? row.id} label="ID"/>
        <CopyValue value={row.access_hash} label="access hash"/>
        <span aria-label={`PTS: ${row.pts ?? 'unavailable'}`}>{row.pts ?? '—'}</span>
        <span>{row.members ? row.members.toLocaleString() : '—'}</span>
        <span>{date(row.last_message_date)}</span>
        <span className="chat-flags">
          {row.creator && <Badge tone="good">owner</Badge>}
          {row.verified && <Badge tone="good">verified</Badge>}
          {row.unread_count > 0 && <Badge tone="warn">{row.unread_count} unread</Badge>}
          {row.left && <Badge tone="bad">left</Badge>}
          {row.kicked && <Badge tone="bad">kicked</Badge>}
          {row.deactivated && <Badge tone="bad">migrated{row.migrated_to ? ` → ${row.migrated_to}` : ''}</Badge>}
        </span>
        <span>{row.channel_id && row.access_hash && row.access_hash !== '0' && <Button tone={selected === row ? 'primary' : undefined} onClick={() => onSelect(row)}>Open</Button>}</span>
      </div>)}
      {!rows.length && <div className="chat-empty">{result.total ? 'No match for this search.' : 'Nothing found for this account.'}</div>}
    </div>
  </div>;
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

function DifferenceJson({ response }) {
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

function ChannelDifference({ channel, session, connected }) {
  const [pts, setPts] = useState(() => String(channel.pts > 0 ? channel.pts : 1));
  const [limit, setLimit] = useState('100');
  const [force, setForce] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [running, setRunning] = useState(false);

  const run = async (event) => {
    event.preventDefault();
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      setResult(await api('/api/custom/channel-difference', {
        session, channel_id: channel.channel_id, access_hash: channel.access_hash, pts, limit, force,
      }));
    } catch (failure) {
      setError(failure);
    } finally {
      setRunning(false);
    }
  };
  const nextPts = result?.response?.pts ?? result?.response?.dialog?.pts;
  return <section className="channel-difference">
    <header><h2>{channel.title || channel.id}</h2><code>updates.getChannelDifference</code></header>
    <dl><dt>Channel ID</dt><dd><CopyValue value={channel.channel_id} label="channel ID"/></dd><dt>Access hash</dt><dd><CopyValue value={channel.access_hash} label="access hash"/></dd></dl>
    <form onSubmit={run}>
      <label className="field"><span>PTS</span><input type="number" min="1" max="2147483647" required value={pts} onChange={(e) => setPts(e.target.value)}/></label>
      <label className="field"><span>Limit</span><input type="number" min="1" max="100" required value={limit} onChange={(e) => setLimit(e.target.value)}/></label>
      <label><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)}/> Force</label>
      <Button tone="primary" type="submit" disabled={!connected || !session || running}>{running ? 'Sending…' : 'Get difference'}</Button>
    </form>
    {error && <><div role="alert" className="chat-empty chat-empty--error">{error.message}</div><RawBase64 label="Raw error response" base64={error.responseBase64} bytes={error.responseBytes}/></>}
    {result && <div className="channel-difference__result">
      <header><strong>{result.response_class?.split('\\').pop() ?? 'Response'}</strong><span>{result.latency_ms} ms</span>
        {Number.isInteger(nextPts) && nextPts > 0 && <Button onClick={() => setPts(String(nextPts))}>Use PTS {nextPts}</Button>}
      </header>
      <DifferenceJson response={result.response}/>
      <details><summary>Raw TL response</summary><RawBase64 label="Raw response" base64={result.response_base64} bytes={result.response_bytes}/></details>
    </div>}
  </section>;
}

function AccountDifference({ session, connected }) {
  const [cursor, setCursor] = useState({ pts: '0', date: '1', qts: '0' });
  const [latestPts, setLatestPts] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [running, setRunning] = useState(false);
  const usable = connected && session && !running;

  const run = async (action) => {
    setRunning(true);
    setResult(null);
    setError(null);
    try {
      const data = await api('/api/custom/account-updates', { session, action, ...cursor });
      setResult(data);
      if (action === 'state') {
        setLatestPts(Number.isInteger(data.response?.pts) ? data.response.pts : null);
      }
    } catch (failure) {
      setError(failure);
    } finally {
      setRunning(false);
    }
  };
  const state = result?.response?.state ?? result?.response?.intermediate_state ?? result?.response;
  const canUseState = ['pts', 'date', 'qts'].every((field) => Number.isInteger(state?.[field]));

  return <section className="channel-difference">
    <header><h2>Account difference</h2><code>updates.getDifference</code></header>
    <p>Fetch account-wide updates for personal chats and regular groups using a previous PTS, date and QTS.</p>
    <div className="difference-json__actions">
      <Button disabled={!usable} onClick={() => run('state')}>Get state</Button>
      <span role="status">Latest PTS <strong>{latestPts ?? '—'}</strong></span>
    </div>
    <form onSubmit={(event) => { event.preventDefault(); void run('difference'); }}>
      {['pts', 'date', 'qts'].map((field) => <div className="account-cursor-field" key={field}>
        <label className="field">
          <span>{field === 'date' ? 'Date (Unix)' : field.toUpperCase()}</span>
          <input type="number" min={field === 'date' ? 1 : 0} max="2147483647" required value={cursor[field]} onChange={(event) => setCursor({ ...cursor, [field]: event.target.value })}/>
        </label>
        {field === 'date' && <Button onClick={() => setCursor((previous) => ({ ...previous, date: String(Math.floor(Date.now() / 1000)) }))}>Now</Button>}
      </div>)}
      <Button tone="primary" type="submit" disabled={!usable}>{running ? 'Sending…' : 'Get difference'}</Button>
    </form>
    {error && <><div role="alert" className="chat-empty chat-empty--error">{error.message}</div><RawBase64 label="Raw error response" base64={error.responseBase64} bytes={error.responseBytes}/></>}
    {result && <div className="channel-difference__result">
      <header><strong>{result.response_class?.split('\\').pop() ?? 'Response'}</strong><span>{result.latency_ms} ms</span>
        {canUseState && <Button onClick={() => setCursor({ pts: String(state.pts), date: String(state.date), qts: String(state.qts) })}>Use returned state</Button>}
      </header>
      <DifferenceJson response={result.response}/>
      <details><summary>Raw TL response</summary><RawBase64 label="Raw response" base64={result.response_base64} bytes={result.response_bytes}/></details>
    </div>}
  </section>;
}

export function CustomRequests({ open, session, connected, onClose, notify }) {
  const [active, setActive] = useState(REQUESTS[0].id);
  const [state, setState] = useState({});
  const [selection, setSelection] = useState({});
  const request = REQUESTS.find((item) => item.id === active);
  const current = state[active] ?? { status: 'idle' };
  const channel = current.data?.items.find((row) => chatKey(row) === selection[active]);

  const run = async () => {
    setState((value) => ({ ...value, [active]: { status: 'running' } }));
    try {
      const data = await api('/api/custom/chats', { kind: request.kind });
      setState((value) => ({ ...value, [active]: { status: 'done', data } }));
    } catch (error) {
      setState((value) => ({ ...value, [active]: { status: 'error', error: error.message, raw: error.responseBase64, rawBytes: error.responseBytes } }));
      notify?.(error.message, 'error');
    }
  };

  return <main className="custom-workspace" hidden={!open}>
    <header className="custom-workspace__heading"><div><h1>Custom requests</h1>{session && <small>{session}</small>}</div><Button onClick={onClose}>Back to monitor</Button></header>
    <div className="custom-requests">
      <nav className="custom-requests__list">
        {REQUESTS.map((item) => <button key={item.id} type="button" className={item.id === active ? 'is-active' : ''} onClick={() => setActive(item.id)}>
          <b>{item.title}</b><small>{item.desc}</small>
        </button>)}
        <button type="button" className={active === 'account' ? 'is-active' : ''} onClick={() => setActive('account')}>
          <b>Account difference</b><small>Personal chats and regular groups</small>
        </button>
      </nav>
      {active === 'account' ? <AccountDifference session={session} connected={connected}/> : <section className="custom-requests__main">
        <header>
          <div><strong>{request.title}</strong><small>messages.getDialogs, paged automatically</small></div>
          <Button tone="primary" icon="refresh" disabled={!connected || current.status === 'running'} onClick={run}>{current.status === 'running' ? 'Loading…' : 'Run'}</Button>
        </header>
        {!connected && <div className="chat-empty">Connect a logged-in client first.</div>}
        {connected && current.status === 'idle' && <div className="chat-empty">Press Run to load the list.</div>}
        {current.status === 'error' && <><div className="chat-empty chat-empty--error">{current.error}</div><RawBase64 label="Raw server response that failed to decode" base64={current.raw} bytes={current.rawBytes}/></>}
        {current.status === 'done' && <>
          <ChatTable result={current.data} selected={channel} onSelect={(row) => setSelection((value) => ({ ...value, [active]: chatKey(row) }))}/>
          {channel && <ChannelDifference key={`${active}:${chatKey(channel)}:${channel.access_hash}`} channel={channel} session={session} connected={connected}/>}
          <details><summary>Raw dialog pages</summary>{(current.data.raw_pages || []).map((page, index) => page && <RawBase64 key={index} label={`Raw response · page ${index + 1}`} base64={page.response_base64} bytes={page.response_bytes}/>)}</details>
        </>}
      </section>}
    </div>
  </main>;
}
