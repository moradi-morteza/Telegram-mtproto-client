import { useEffect, useMemo, useState } from 'react';
import { Button, Modal, shortId } from './components.jsx';

const ACTIVE_STATES = ['queued', 'running'];
const SAMPLE = {
  location_type: 'document', file_name: 'download.bin', size: '',
  volume_id: '', local_id: '', secret: '', id: '',
  access_hash: '', file_reference: '', thumb_size: '',
};

const number = (value) => Number(value || 0).toLocaleString();
const bytes = (value) => {
  const amount = Number(value || 0);
  if (amount < 1024) return `${amount} B`;
  if (amount < 1024 ** 2) return `${(amount / 1024).toFixed(1)} KiB`;
  if (amount < 1024 ** 3) return `${(amount / 1024 ** 2).toFixed(2)} MiB`;
  return `${(amount / 1024 ** 3).toFixed(2)} GiB`;
};

function JobCard({ job, onSend }) {
  const progress = job.progress || {};
  const expected = Number(progress.expected_bytes || job.request?.size || 0);
  const transferred = Number(progress.bytes || 0);
  const settled = Number(progress.completed || 0);
  const total = Number(progress.total || 1);
  const ratio = transferred > 0 && expected > 0 ? transferred / expected : settled / total;
  const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  const active = ACTIVE_STATES.includes(job.state);
  const uploading = job.kind === 'upload';
  const title = job.request?.file_name || (uploading ? 'Media upload' : 'Media download');
  const inputFile = job.result?.input_file;
  const deliveries = job.result?.deliveries || [];
  return <article className={`download-job download-job--${job.state}`}>
    <header><div><strong>{title}</strong><small>{`session ${shortId(job.session_name, 8, 5)}`}</small></div><span>{job.state.replaceAll('_', ' ')}</span></header>
    <div className="download-progress"><i style={{ width: `${percent}%` }}/></div>
    <div className="download-job__stats"><span><b>{percent}%</b> progress</span><span><b>{bytes(transferred)}</b> {uploading ? 'sent' : 'received'}</span><span><b>{number(progress.chunks)}</b> chunks</span><span><b>{Number(progress.throughput_mib_per_second || 0).toFixed(2)}</b> MiB/s</span></div>
    {inputFile && <div className="upload-result"><span><b>{inputFile._}</b><small>type</small></span><span><b>{shortId(inputFile.id, 8, 6)}</b><small>file ID</small></span><span><b>{number(inputFile.parts)}</b><small>parts</small></span><span><b>{job.result.mime_type}</b><small>MIME</small></span></div>}
    {deliveries.length > 0 && <div className="upload-deliveries"><strong>Sent {deliveries.length} time{deliveries.length === 1 ? '' : 's'}</strong><span>last: {deliveries.at(-1).peer_type} {deliveries.at(-1).peer_id} · {deliveries.at(-1).latency_ms} ms</span></div>}
    <footer><code>DC {job.request?.dc || 'auto'}</code><small>{active ? progress.phase : `${number(progress.download_ok)} ok · ${number(progress.download_failed)} failed`}</small>{job.result?.url && <a href={job.result.url} download={job.result.name}>Save file</a>}{inputFile && <button onClick={() => navigator.clipboard.writeText(JSON.stringify(inputFile, null, 2))}>Copy InputFile</button>}{inputFile && <button className="send-upload-button" onClick={() => onSend(job)}>Send file</button>}</footer>
    {(job.error || progress.last_error) && <p className="download-error">{job.error || progress.last_error}</p>}
  </article>;
}

function UploadSendModal({ job, onClose, onSend }) {
  const [form, setForm] = useState({ peer_type: 'user', peer_id: '', access_hash: '', caption: '', mime_type: 'application/octet-stream' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!job) return;
    setForm({ peer_type: 'user', peer_id: '', access_hash: '', caption: '', mime_type: job.result?.mime_type || 'application/octet-stream' });
    setError('');
  }, [job]);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submit = async (event) => {
    event.preventDefault(); setSubmitting(true); setError('');
    try { await onSend({ job_id: job.id, ...form }); onClose(); }
    catch (failure) { setError(failure.message); }
    finally { setSubmitting(false); }
  };
  return <Modal open={Boolean(job)} title="Send uploaded file" onClose={onClose} actions={<Button onClick={onClose}>Close</Button>}><form className="upload-send-form" onSubmit={submit}>
    <div className="upload-send-file"><strong>{job?.result?.name}</strong><small>{job ? `${bytes(job.result?.size)} · ${job.result?.mime_type} · session ${shortId(job.session_name, 8, 5)}` : ''}</small></div>
    <label className="field"><span>Destination type</span><select value={form.peer_type} onChange={(e) => set('peer_type', e.target.value)}><option value="user">User</option><option value="chat">Basic group / chat</option><option value="channel">Channel / supergroup</option></select></label>
    <label className="field"><span>{form.peer_type === 'user' ? 'User ID' : form.peer_type === 'chat' ? 'Chat ID' : 'Channel ID'}</span><input value={form.peer_id} onChange={(e) => set('peer_id', e.target.value)} inputMode="numeric" placeholder="123456" required/></label>
    {form.peer_type !== 'chat' && <label className="field"><span>Access hash</span><input value={form.access_hash} onChange={(e) => set('access_hash', e.target.value)} inputMode="numeric" placeholder="123456789" required/></label>}
    <label className="field"><span>MIME type</span><input value={form.mime_type} onChange={(e) => set('mime_type', e.target.value)} required/></label>
    <label className="field"><span>Caption</span><textarea value={form.caption} onChange={(e) => set('caption', e.target.value)} maxLength="4096" placeholder="Optional message caption"/></label>
    {error && <div className="download-form-error">{error}</div>}
    <Button type="submit" tone="primary" disabled={submitting || !form.peer_id || (form.peer_type !== 'chat' && !form.access_hash)}>{submitting ? 'Sending…' : 'Send with messages.sendMedia'}</Button>
  </form></Modal>;
}

export function DownloadCenter({ open, sessions, preferredSession, jobs, onClose, onStart, onUpload, onSend, onRefresh }) {
  const authorized = useMemo(() => sessions.filter((session) => session.authorization?.state === 'logged_in'), [sessions]);
  const [mode, setMode] = useState('single');
  const [submitting, setSubmitting] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [sendJob, setSendJob] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ session_name: '', dc: 0, ...SAMPLE });

  useEffect(() => {
    if (!open) return;
    const preferred = authorized.find((session) => session.name === preferredSession)?.name || authorized[0]?.name || '';
    setForm((current) => ({ ...current, session_name: preferred }));
    setUploadFile(null);
    setError('');
    onRefresh().catch(() => {});
  }, [open, preferredSession]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submit = async (event) => {
    event.preventDefault(); setError(''); setSubmitting(true);
    try {
      if (mode === 'upload') {
        const payload = new FormData();
        payload.append('file', uploadFile);
        payload.append('session_name', form.session_name);
        await onUpload(payload);
      } else {
        await onStart(form);
      }
    }
    catch (failure) { setError(failure.message); }
    finally { setSubmitting(false); }
  };
  const activeForSession = jobs.some((job) => ACTIVE_STATES.includes(job.state) && job.session_name === form.session_name && job.mode === mode);
  const canSubmit = Boolean(form.session_name) && (mode !== 'upload' || Boolean(uploadFile));

  return <><Modal open={open} wide title="Transfer center" onClose={onClose} actions={<><Button onClick={onClose}>Close</Button><Button icon="refresh" onClick={() => onRefresh().catch(() => {})}>Refresh jobs</Button></>}>
    <div className="download-center">
      <section className="download-compose">
        <div className="download-tabs"><button className={mode === 'single' ? 'is-active' : ''} onClick={() => setMode('single')}>Download</button><button className={mode === 'upload' ? 'is-active' : ''} onClick={() => setMode('upload')}>Upload</button></div>
        <p className="download-note">{mode === 'single' ? 'Downloads through a media connection on the selected Telegram data center.' : 'Uploads a local file and returns a reusable InputFile descriptor.'}</p>
        <form onSubmit={submit}>
          <label className="field field--wide"><span>Authorized session</span><select value={form.session_name} onChange={(e) => set('session_name', e.target.value)} required><option value="">Select session</option>{authorized.map((session) => <option key={session.name} value={session.name}>{session.authorization?.display_name || session.name} — {session.connection.host}:{session.connection.port}</option>)}</select><small>Connect this session in the monitor before starting a transfer.</small></label>
          {mode === 'single' && <label className="field"><span>Media data center</span><select value={form.dc} onChange={(e) => set('dc', Number(e.target.value))}>
            <option value="0">Automatic</option>{[1, 2, 3, 4, 5].map((dc) => <option key={dc} value={dc}>DC {dc}</option>)}
          </select></label>}
          {mode === 'upload' ? <label className="upload-file-picker"><span>Select local file</span><input type="file" onChange={(e) => setUploadFile(e.target.files?.[0] || null)} required/><strong>{uploadFile ? `${uploadFile.name} · ${bytes(uploadFile.size)}` : 'Choose a file up to the configured UI limit'}</strong><small>Files above 10 MiB automatically use upload.saveBigFilePart; smaller files use upload.saveFilePart.</small></label> : <div className="download-file-fields"><label className="field"><span>Location type</span><select value={form.location_type} onChange={(e) => set('location_type', e.target.value)}><option value="document">Document</option><option value="photo">Photo</option><option value="legacy">Legacy</option></select></label><label className="field"><span>Expected size (bytes)</span><input type="number" min="1" max="2147483647" value={form.size} onChange={(e) => set('size', e.target.value)} required/></label><label className="field field--wide"><span>Output filename</span><input value={form.file_name} onChange={(e) => set('file_name', e.target.value)} required/></label>
            {form.location_type === 'legacy' ? <><label className="field"><span>Volume ID</span><input value={form.volume_id} onChange={(e) => set('volume_id', e.target.value)} required/></label><label className="field"><span>Local ID</span><input type="number" value={form.local_id} onChange={(e) => set('local_id', e.target.value)} required/></label><label className="field field--wide"><span>Secret</span><input value={form.secret} onChange={(e) => set('secret', e.target.value)} required/></label></> : <><label className="field"><span>{form.location_type === 'photo' ? 'Photo ID' : 'Document ID'}</span><input value={form.id} onChange={(e) => set('id', e.target.value)} required/></label><label className="field"><span>Access hash</span><input value={form.access_hash} onChange={(e) => set('access_hash', e.target.value)} required/></label><label className="field"><span>Thumb size</span><input value={form.thumb_size} onChange={(e) => set('thumb_size', e.target.value)} placeholder="original"/></label></>}
            <label className="field field--wide"><span>File reference (base64)</span><input value={form.file_reference} onChange={(e) => set('file_reference', e.target.value)} placeholder="Optional when the server accepts an empty reference"/></label>
          </div>}
          {error && <div className="download-form-error">{error}</div>}
          <Button type="submit" tone="primary" icon="download" disabled={submitting || activeForSession || !canSubmit}>{submitting ? 'Starting…' : activeForSession ? 'A job is already active' : mode === 'upload' ? 'Start file upload' : 'Start file download'}</Button>
        </form>
      </section>
      <aside className="download-jobs"><header><div><strong>Transfer jobs</strong><small>Saved on this machine</small></div><span>{jobs.filter((job) => ACTIVE_STATES.includes(job.state)).length} active</span></header><div>{jobs.length ? jobs.map((job) => <JobCard key={job.id} job={job} onSend={setSendJob}/>) : <div className="download-empty">No upload or download jobs yet.</div>}</div></aside>
    </div>
  </Modal><UploadSendModal job={sendJob} onClose={() => setSendJob(null)} onSend={onSend}/></>;
}
