import { useCallback, useEffect, useRef, useState } from 'react';
import { api, readDefaultConnection, readDefaultMediaConnection, uploadApi } from './api.js';
import { AuthorizeModal, ControlRail, EventConsole, MetricsBar, NewSessionModal, RequestConsole, ServerManager, SessionInfo, SessionManager, SessionPool, TopBar } from './panels.jsx';
import { DownloadCenter } from './downloads.jsx';
import { CustomRequests } from './custom.jsx';
import { ChatExportCenter } from './exports.jsx';

const initialTheme = () => {
  const saved = localStorage.getItem('telegram-pool-theme');
  const value = saved === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = value;
  return value;
};

const BULK_CONCURRENCY = 10;

async function runConcurrent(items, operation, limit = BULK_CONCURRENCY) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      try {
        results[index] = { status: 'fulfilled', value: await operation(items[index], index) };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

export default function App() {
  const [theme, setTheme] = useState(initialTheme);
  const [connectionDefaults] = useState(readDefaultConnection);
  const [mediaDefaults] = useState(readDefaultMediaConnection);
  const [statuses, setStatuses] = useState({});
  const [connecting, setConnecting] = useState({});
  const [connectingAll, setConnectingAll] = useState(false);
  const [stoppingAll, setStoppingAll] = useState(false);
  const cancelConnectAll = useRef(false);
  const [connectionErrors, setConnectionErrors] = useState({});
  const [sessions, setSessions] = useState([]);
  const [sessionWarnings, setSessionWarnings] = useState([]);
  const [servers, setServers] = useState([]);
  const [selectedName, setSelectedName] = useState('');
  const [events, setEvents] = useState([]);
  const [visibleEventCount, setVisibleEventCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [creationProgress, setCreationProgress] = useState(null);
  const [managerOpen, setManagerOpen] = useState(false);
  const [serversOpen, setServersOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [exportsOpen, setExportsOpen] = useState(false);
  const [downloadSession, setDownloadSession] = useState('');
  const [downloadJobs, setDownloadJobs] = useState([]);
  const [exportJobs, setExportJobs] = useState([]);
  const [authorizeSession, setAuthorizeSession] = useState(null);
  const [infoSession, setInfoSession] = useState(null);
  const [toast, setToast] = useState(null);
  const connectionAttempts = useRef(new Set());
  const [trafficVersion, setTrafficVersion] = useState(0);
  const busyRef = useRef(false);
  const operationVersion = useRef(0);
  const status = statuses[selectedName] ?? { status: 'disconnected' };
  const setStatus = (next) => {
    if (next?.saved_session) setStatuses((current) => ({ ...current, [next.saved_session]: next }));
  };

  const notify = useCallback((message, tone = 'success') => {
    setToast({ message, tone });
    window.setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('telegram-pool-theme', theme); }, [theme]);

  const refreshStatus = useCallback(async (silent = false, background = false) => {
    if (background && busyRef.current) return;
    const version = operationVersion.current;
    try {
      const current = await api('/api/status');
      if (version === operationVersion.current && (!background || !busyRef.current)) setStatuses(current.clients ?? {});
    }
    catch (error) { if (!silent) notify(error.message, 'error'); }
  }, [notify]);

  const refreshSessions = useCallback(async () => {
    const data = await api('/api/sessions');
    setSessions(data.sessions);
    setSessionWarnings(data.warnings || []);
    setSelectedName((current) => current && data.sessions.some((session) => session.name === current) ? current : data.sessions[0]?.name || '');
  }, []);
  const refreshServers = useCallback(async () => setServers(await api('/api/servers')), []);
  const refreshDownloadJobs = useCallback(async () => setDownloadJobs(await api('/api/media/jobs')), []);
  const refreshExportJobs = useCallback(async () => setExportJobs(await api('/api/chat-exports')), []);

  useEffect(() => {
    setEvents([]);
    if (!selectedName) return;
    let active = true;
    let polling = false;
    let after = 0;
    const poll = async () => {
      if (polling) return;
      polling = true;
      try {
        const incoming = await api(`/api/traffic?session=${encodeURIComponent(selectedName)}&after=${after}`);
        if (active && incoming.length) {
          after = incoming.at(-1).id;
          setEvents((current) => [...current, ...incoming].slice(-500));
        }
      } catch { /* retry on next tick */ }
      finally { polling = false; }
    };
    void poll();
    const timer = window.setInterval(poll, 800);
    return () => { active = false; clearInterval(timer); };
  }, [selectedName, trafficVersion]);

  useEffect(() => {
    refreshStatus(false, true); refreshSessions().catch((error) => notify(error.message, 'error')); refreshServers().catch((error) => notify(error.message, 'error')); refreshDownloadJobs().catch(() => {}); refreshExportJobs().catch(() => {});
    const statusTimer = window.setInterval(() => refreshStatus(true, true), 2500);
    const sessionsTimer = window.setInterval(() => refreshSessions().catch(() => {}), 10000);
    const downloadTimer = window.setInterval(() => refreshDownloadJobs().catch(() => {}), 1200);
    const exportTimer = window.setInterval(() => refreshExportJobs().catch(() => {}), 1500);
    return () => { clearInterval(statusTimer); clearInterval(sessionsTimer); clearInterval(downloadTimer); clearInterval(exportTimer); };
  }, [notify, refreshDownloadJobs, refreshExportJobs, refreshServers, refreshSessions, refreshStatus]);

  const run = async (operation) => {
    if (busyRef.current) return;
    operationVersion.current++;
    busyRef.current = true; setBusy(true);
    try { return await operation(); }
    catch (error) { notify(error.message, 'error'); throw error; }
    finally { busyRef.current = false; setBusy(false); }
  };

  const connectSession = async (name = selectedName, bulk = false) => {
    if (!name || (!bulk && busyRef.current) || statuses[name]?.status === 'connected' || connectionAttempts.current.has(name)) return false;
    connectionAttempts.current.add(name);
    setConnectionErrors((current) => ({ ...current, [name]: '' }));
    setConnecting((current) => ({ ...current, [name]: true }));
    try {
      const next = await api('/api/sessions/load', { name });
      operationVersion.current++;
      setStatus(next);
      setSelectedName((current) => current === name ? next.saved_session : current);
      if (!bulk) notify(`Client ${next.saved_session} connected`);
      return true;
    } catch (error) {
      setConnectionErrors((current) => ({ ...current, [name]: error.message }));
      if (!bulk) notify(error.message, 'error');
      return false;
    } finally {
      connectionAttempts.current.delete(name);
      setConnecting((current) => ({ ...current, [name]: false }));
    }
  };

  const createSession = async (form) => {
    try {
      await run(async () => {
        const { count } = form;
        if (!Number.isSafeInteger(count) || count < 1) throw new Error('Enter a positive whole number of sessions.');

        const connection = { host: form.host, port: form.port, dc: form.dc, client_type: form.client_type, device_model: form.device_model, system_version: form.system_version, app_version: form.app_version, language_code: form.language_code };
        let created = 0;
        let lastSession = '';
        setNewOpen(false);
        setCreationProgress({ created, count });

        try {
          const results = await runConcurrent(Array.from({ length: count }), async () => {
            const next = await api('/api/connect', { ...connection, session_name: count === 1 ? form.name : '' });
            created++;
            lastSession = next.saved_session || form.name;
            setStatus(next);
            setSelectedName(lastSession);
            setCreationProgress({ created, count });
            return next;
          });
          const failures = results.filter((result) => result.status === 'rejected');
          if (failures.length) {
            throw new Error(`Created ${created} of ${count} sessions. ${failures[0].reason.message}`);
          }
        } finally {
          setCreationProgress(null);
          await Promise.allSettled([refreshStatus(true), refreshSessions()]);
        }

        notify(count === 1 ? `Session ${lastSession || 'new'} created` : `${created} sessions created`);
      });
    } catch { /* reported */ }
  };

  const connectAll = async () => {
    if (connectionAttempts.current.size) return;
    try {
      await run(async () => {
        cancelConnectAll.current = false;
        setConnectingAll(true);
        try {
          const pending = sessions.filter(({ name }) => statuses[name]?.status !== 'connected');
          const results = await runConcurrent(pending, async ({ name }) => {
            if (cancelConnectAll.current) return false;
            return connectSession(name, true);
          });
          const connectedCount = results.filter((result) => result.status === 'fulfilled' && result.value).length;
          if (cancelConnectAll.current) {
            await disconnectPool();
          } else {
            const failures = pending.length - connectedCount;
            notify(`${connectedCount} connected${failures ? `, ${failures} failed` : ''}`, failures ? 'error' : 'success');
          }
        } finally {
          setConnectingAll(false);
          setStoppingAll(false);
        }
      });
    } catch { /* reported */ }
  };
  const disconnectPool = async () => {
    const current = await api('/api/status');
    const online = Object.entries(current.clients ?? {}).filter(([, client]) => client.status === 'connected');
    const results = await runConcurrent(online, ([name]) => api('/api/disconnect', { session: name }));
    const updated = await api('/api/status');
    setStatuses(updated.clients ?? {});
    const remaining = Object.values(updated.clients ?? {}).filter((client) => client.status === 'connected').length;
    const failures = results.filter((result) => result.status === 'rejected').length;
    notify(remaining ? `${remaining} still connected · ${failures} stop requests failed` : 'All clients disconnected. Saved sessions are still listed.', remaining ? 'error' : 'success');
  };
  const stopAll = async () => {
    if (connectingAll) {
      cancelConnectAll.current = true;
      setStoppingAll(true);
      return;
    }
    if (connectionAttempts.current.size) return;
    try {
      await run(async () => {
        setStoppingAll(true);
        try { await disconnectPool(); }
        finally { setStoppingAll(false); }
      });
    } catch { /* reported */ }
  };
  const disconnectSession = async (name) => {
    try { await run(async () => { setStatus(await api('/api/disconnect', { session: name })); notify(`Client ${name} disconnected`); }); }
    catch { /* reported */ }
  };
  const save = async () => {
    try { await run(async () => { await api('/api/sessions/save', { session: selectedName }); await refreshSessions(); notify('Session metadata saved'); }); } catch { /* reported */ }
  };
  const clearLog = async () => {
    if (!selectedName) return;
    try { await api('/api/traffic/clear', { session: selectedName }); setTrafficVersion((value) => value + 1); notify('Event log cleared'); } catch (error) { notify(error.message, 'error'); }
  };
  const finishAuthorization = async (result) => {
    if (result.status) {
      setStatus(result.status); setAuthorizeSession(null);
      await refreshSessions(); notify('Session authorized');
    }
    return result;
  };
  const sendCode = async (name, phone) => run(async () => {
    const result = await api('/api/auth/send-code', { session_name: name, phone });
    if (result.phone) notify(`Code sent to ${result.phone}`);
    if (!result.status) await refreshStatus(true);
    return finishAuthorization(result);
  });
  const signIn = async (name, code) => {
    try { return await run(async () => finishAuthorization(await api('/api/auth/sign-in', { session_name: name, code }))); }
    catch { /* reported */ }
  };
  const signInPassword = async (name, password) => {
    try { return await run(async () => finishAuthorization(await api('/api/auth/password', { session_name: name, password }))); }
    catch { /* reported */ }
  };
  const deleteSession = async (name) => {
    if (!window.confirm(`Delete session “${name}” and its local key state?`)) return;
    try { await run(async () => { await api('/api/sessions/delete', { name }); if (selectedName === name) setSelectedName(''); await refreshSessions(); await refreshStatus(true); notify(`Session ${name} deleted`); }); } catch { /* reported */ }
  };
  const deleteAllSessions = async () => {
    if (connectionAttempts.current.size) return;
    try {
      await run(async () => {
        const { sessions: saved } = await api('/api/sessions');
        if (!saved.length || !window.confirm(`Permanently delete all ${saved.length} saved sessions and their local keys, including authorized sessions?`)) return;
        const failed = [];
        for (const { name } of saved) {
          try {
            await api('/api/sessions/delete', { name });
          } catch (error) {
            failed.push(error.message);
          }
        }
        await Promise.all([refreshSessions(), refreshStatus(true)]);
        const deleted = saved.length - failed.length;
        notify(failed.length ? `${deleted} deleted, ${failed.length} failed. ${failed[0]}` : `${deleted} sessions deleted`, failed.length ? 'error' : 'success');
      });
    } catch { /* reported */ }
  };
  const copyInfo = async (rows) => { await navigator.clipboard.writeText(rows.map(([key, value]) => `${key}: ${value}`).join('\n')); notify('Session info copied'); };
  const saveServers = async (items) => {
    try { await run(async () => { setServers(await api('/api/servers', { servers: items })); setServersOpen(false); notify('Server list saved to config/servers.json'); }); } catch { /* reported */ }
  };
  const executeRequest = useCallback(async (code, target) => {
    if (busyRef.current) throw new Error('Client is busy');
    operationVersion.current++;
    busyRef.current = true; setBusy(true);
    try {
      if (target !== 'all') return await api('/api/execute', { code, session: selectedName });
      const { clients } = await api('/api/status');
      const targets = Object.entries(clients ?? {}).filter(([, client]) => client.status === 'connected');
      if (!targets.length) throw new Error('No connected clients');
      const results = await runConcurrent(targets, async ([session]) => {
        const response = await api('/api/execute', { code, session });
        return { session, responseClass: response.response_class, latency: response.latency_ms };
      });
      return { results: results.map((result, index) => result.status === 'fulfilled' ? result.value : { session: targets[index][0], error: result.reason.message }) };
    }
    catch (error) { notify(error.message, 'error'); throw error; }
    finally { busyRef.current = false; setBusy(false); }
  }, [notify, selectedName]);
  const openDownloads = (sessionName = selectedName) => { setDownloadSession(sessionName || ''); setDownloadsOpen(true); };
  const startDownload = async (input) => {
    const job = await api('/api/media/download', input);
    setDownloadJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
    notify(`Download started for ${job.session_name}`);
    return job;
  };
  const startUpload = async (formData) => {
    const job = await uploadApi('/api/media/upload', formData);
    setDownloadJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
    notify(`Upload started for ${job.session_name}`);
    return job;
  };
  const sendUpload = async (input) => {
    if (busyRef.current) throw new Error('Client is busy');
    operationVersion.current++;
    busyRef.current = true; setBusy(true);
    try {
      const result = await api('/api/media/send', input);
      setDownloadJobs((current) => [result.job, ...current.filter((item) => item.id !== result.job.id)]);
      setStatus(result.status);
      await refreshSessions();
      notify(`File sent to ${result.delivery.peer_type} ${result.delivery.peer_id}`);
      return result;
    } catch (error) { notify(error.message, 'error'); throw error; }
    finally { busyRef.current = false; setBusy(false); }
  };
  const startChatExport = async (input) => {
    const job = await api('/api/chat-exports', input);
    setExportJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
    notify(`Chat export started for ${job.request.peer_type} ${job.request.peer_id}`);
    return job;
  };
  const deleteChatExport = async (job) => {
    if (!window.confirm(`Delete export ${job.request.peer_type} ${job.request.peer_id} and all downloaded media?`)) return;
    const next = await api('/api/chat-exports/delete', { id: job.id });
    setExportJobs(next);
    notify('Chat export history deleted');
  };
  const connectedCount = Object.values(statuses).filter((client) => client.status === 'connected').length;
  const activeSession = status.status === 'connected' ? status.saved_session : null;
  const selectionConnected = Boolean(activeSession && activeSession === selectedName);
  const activeDownloads = downloadJobs.filter((job) => ['queued', 'running'].includes(job.state)).length;

  return <div className="pool-app">
    <TopBar creatingSessions={Boolean(creationProgress)} onExport={() => setExportsOpen(true)} onCustom={() => setCustomOpen(true)} theme={theme} status={status} sessionCount={sessions.length} connectedCount={connectedCount} activeDownloads={activeDownloads} onTheme={() => setTheme((value) => value === 'dark' ? 'light' : 'dark')} onNewSession={() => setNewOpen(true)} onManage={() => setManagerOpen(true)} onServers={() => setServersOpen(true)} onDownloads={() => openDownloads()}/>
    <div className="pool-layout" hidden={customOpen}>
      <ControlRail selectionConnected={selectionConnected} busy={busy || Object.values(connecting).some(Boolean)} connectingAll={connectingAll} stoppingAll={stoppingAll} canConnect={sessions.some(({ name }) => statuses[name]?.status !== 'connected')} canStop={connectedCount > 0} onConnect={connectAll} onDisconnect={stopAll} onSave={save}/>
      <SessionPool creationProgress={creationProgress} sessions={sessions} warnings={sessionWarnings} selectedName={selectedName} statuses={statuses} connecting={connecting} connectionErrors={connectionErrors} busy={busy} onSelect={setSelectedName} onConnect={connectSession} onDisconnect={disconnectSession} onAuthorize={setAuthorizeSession} onInfo={setInfoSession} onDownload={openDownloads} onDelete={deleteSession} onRefresh={() => refreshSessions().catch((error) => notify(error.message, 'error'))}/>
      <main className="monitor"><EventConsole key={selectedName} events={events} activeSession={activeSession} onClear={clearLog} onVisibleCount={setVisibleEventCount}/><RequestConsole connected={selectionConnected} connectedCount={connectedCount} session={selectedName} busy={busy} onExecute={executeRequest}/><MetricsBar status={status} eventCount={visibleEventCount}/></main>
    </div>
    <NewSessionModal open={newOpen} defaults={connectionDefaults} servers={servers} busy={busy} onClose={() => setNewOpen(false)} onSubmit={createSession}/>
    <AuthorizeModal session={authorizeSession} busy={busy} onClose={() => setAuthorizeSession(null)} onSendCode={sendCode} onSignIn={signIn} onPassword={signInPassword}/>
    <SessionManager open={managerOpen} sessions={sessions} selectedName={selectedName} statuses={statuses} connecting={connecting} busy={busy} onClose={() => setManagerOpen(false)} onSelect={setSelectedName} onConnect={connectSession} onAuthorize={setAuthorizeSession} onDelete={deleteSession} onDeleteAll={deleteAllSessions}/>
    <ServerManager open={serversOpen} servers={servers} busy={busy} onClose={() => setServersOpen(false)} onSave={saveServers}/>
    <DownloadCenter open={downloadsOpen} sessions={sessions} preferredSession={downloadSession} jobs={downloadJobs} onClose={() => setDownloadsOpen(false)} onStart={startDownload} onUpload={startUpload} onSend={sendUpload} onRefresh={refreshDownloadJobs}/>
    <ChatExportCenter open={exportsOpen} sessions={sessions} preferredSession={selectedName} defaults={mediaDefaults} jobs={exportJobs} onClose={() => setExportsOpen(false)} onStart={startChatExport} onDelete={deleteChatExport} onRefresh={refreshExportJobs}/>
    <CustomRequests key={status.saved_session ?? ''} open={customOpen} session={status.saved_session} connected={status.status === 'connected'} onClose={() => setCustomOpen(false)} notify={notify}/>
    <SessionInfo session={infoSession} status={statuses[infoSession?.name] ?? {}} onClose={() => setInfoSession(null)} onCopy={copyInfo}/>
    {toast && <div className={`toast toast--${toast.tone}`}><i/>{toast.message}</div>}
  </div>;
}
