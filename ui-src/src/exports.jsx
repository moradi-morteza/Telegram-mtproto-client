import { useEffect, useMemo, useState } from 'react';
import { Button, Modal, shortId } from './components.jsx';

const ACTIVE = ['queued', 'running'];

function ExportJob({ job, onDelete }) {
  const progress = job.progress || {};
  const total = Number(progress.total || job.request?.limit || 1);
  const current = Number(progress.messages || 0);
  const percent = Math.max(0, Math.min(100, Math.round((current / total) * 100)));
  return <article className={`export-job export-job--${job.state}`}>
    <header><div><strong>{job.request.peer_type} {job.request.peer_id}</strong><small>session {shortId(job.session_name, 7, 5)}</small></div><span>{job.state.replaceAll('_', ' ')}</span></header>
    <div className="download-progress"><i style={{ width: `${percent}%` }}/></div>
    <div className="export-job__stats"><span><b>{current}</b> / {total} messages</span><span><b>{progress.media_downloaded || 0}</b> media saved</span><span><b>{progress.media_failed || 0}</b> media failed</span><span>{progress.phase?.replaceAll('_', ' ')}</span></div>
    {job.error && <p className="download-error">{job.error}</p>}
    <details className="export-log"><summary>Logs ({job.logs?.length || 0})</summary><div>{(job.logs || []).map((entry, index) => <p className={`is-${entry.level}`} key={`${entry.time}-${index}`}><time>{new Date(entry.time).toLocaleTimeString()}</time><span>{entry.message}</span></p>)}</div></details>
    <footer><span>{job.result ? `${job.result.message_count} messages exported` : job.state.replaceAll('_', ' ')}</span>{job.result && <><a href={job.result.view_url} target="_blank" rel="noreferrer">Open HTML</a><a href={job.result.download_url}>Download ZIP</a></>}<button className="export-delete" disabled={ACTIVE.includes(job.state)} onClick={() => onDelete(job)}>Delete</button></footer>
  </article>;
}

export function ChatExportCenter({ open, sessions, defaults, jobs, preferredSession, onClose, onStart, onDelete, onRefresh }) {
  const authorized = useMemo(() => sessions.filter((item) => item.authorization?.state === 'logged_in'), [sessions]);
  const [form, setForm] = useState({ session_name: '', peer_type: 'user', peer_id: '', access_hash: '', limit: 100, download_media: true, media_host: defaults.host, media_port: defaults.port, media_dc: defaults.dc });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    const selected = authorized.find((item) => item.name === preferredSession)?.name || authorized[0]?.name || '';
    setForm((current) => ({ ...current, session_name: selected }));
    setError('');
    onRefresh().catch(() => {});
  }, [open, preferredSession]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const active = jobs.some((job) => job.session_name === form.session_name && ACTIVE.includes(job.state));
  const submit = async (event) => {
    event.preventDefault(); setSubmitting(true); setError('');
    try { await onStart({ ...form, limit: Number(form.limit), media_port: Number(form.media_port), media_dc: Number(form.media_dc) }); }
    catch (failure) { setError(failure.message); }
    finally { setSubmitting(false); }
  };
  return <Modal open={open} wide title="Chat export" onClose={onClose} actions={<><Button onClick={onClose}>Close</Button><Button icon="refresh" onClick={() => onRefresh().catch(() => {})}>Refresh jobs</Button></>}>
    <div className="export-center">
      <section className="export-compose">
        <p>Fetch history with <code>messages.getHistory</code>, optionally download media, and create a portable HTML + JSON + media ZIP.</p>
        <form onSubmit={submit}>
          <label className="field field--wide"><span>Authorized session</span><select value={form.session_name} onChange={(e) => set('session_name', e.target.value)} required><option value="">Select session</option>{authorized.map((session) => <option key={session.name} value={session.name}>{session.authorization?.display_name || session.name} — {session.connection.host}:{session.connection.port}</option>)}</select></label>
          <div className="export-peer-grid"><label className="field"><span>Peer type</span><select value={form.peer_type} onChange={(e) => set('peer_type', e.target.value)}><option value="user">User</option><option value="chat">Basic group</option><option value="channel">Channel / supergroup</option></select></label><label className="field"><span>Peer ID</span><input value={form.peer_id} onChange={(e) => set('peer_id', e.target.value)} inputMode="numeric" placeholder="123456" required/></label>{form.peer_type !== 'chat' && <label className="field"><span>Access hash</span><input value={form.access_hash} onChange={(e) => set('access_hash', e.target.value)} inputMode="numeric" placeholder="123456789" required/></label>}<label className="field"><span>Message limit</span><input type="number" min="1" max="5000" value={form.limit} onChange={(e) => set('limit', e.target.value)} required/></label></div>
          <label className="check-field export-media-toggle"><input type="checkbox" checked={form.download_media} onChange={(e) => set('download_media', e.target.checked)}/><span>Download documents and the largest available photo</span></label>
          {form.download_media && <fieldset className="export-media-endpoint"><legend>Media endpoint</legend><div><label className="field"><span>Host</span><input value={form.media_host} onChange={(e) => set('media_host', e.target.value)} required/></label><label className="field"><span>Port</span><input type="number" min="1" max="65535" value={form.media_port} onChange={(e) => set('media_port', e.target.value)} required/></label><label className="field"><span>Fallback DC</span><input type="number" min="1" value={form.media_dc} onChange={(e) => set('media_dc', e.target.value)} required/></label></div><small>The DC embedded in each media object is preferred.</small></fieldset>}
          {error && <div className="download-form-error">{error}</div>}
          <Button type="submit" tone="primary" icon="download" disabled={submitting || active || !form.session_name || !form.peer_id || (form.peer_type !== 'chat' && !form.access_hash)}>{submitting ? 'Starting…' : active ? 'This session already has an export' : 'Start chat export'}</Button>
        </form>
      </section>
      <aside className="export-jobs"><header><div><strong>Export jobs</strong><small>Results remain in .state/ui-chat-exports</small></div><span>{jobs.filter((job) => ACTIVE.includes(job.state)).length} active</span></header><div>{jobs.length ? jobs.map((job) => <ExportJob key={job.id} job={job} onDelete={onDelete}/>) : <div className="download-empty">No chat exports yet.</div>}</div></aside>
    </div>
  </Modal>;
}
