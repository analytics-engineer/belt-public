import React, { useEffect, useState } from 'react';
import ChainRunsArchive from '../Monitoring/ChainRunsArchive';
import ProcessChainCanvas from './ProcessChainCanvas';
import ProcessChainToolbar from './ProcessChainToolbar';
import useStore from '../../store';
import { t } from '../../i18n';
import { confirmDialog, notify } from '../Feedback';
import { TopbarIcon } from '../../TopbarButton';
import PythonScriptEditor from '../../nodeSettings/fields/PythonScriptEditor';

export default function ProcessChainWorkspace({
  activeTab,
  isChainMonitoring,
  activeChainId,
  chainSchedule,
  cronExpr,
  setCronExpr,
  cronLoading,
  saveCron,
  pauseCron,
  enableCron,
  chainMonitorState,
  setChainMonitorState,
  displayedNodes,
  displayedEdges,
  flowStatusById,
  savedFlows,
  connections,
  isReadOnlyCanvas,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onNodeDoubleClick,
  onNodeSettings,
  chainSettingsNode,
  onCloseNodeSettings,
  updateNodeData,
  addNode,
  handleApplyToStore,
  saveFlow,
  runFlow,
  apiUrl
}) {
  const { locale, updateTabFileData } = useStore();
  const [handlerFiles, setHandlerFiles] = useState([]);
  const [handlerUploadFile, setHandlerUploadFile] = useState(null);
  const [notificationsModalOpen, setNotificationsModalOpen] = useState(false);
  // Editor mounts on first open and then stays mounted, so hiding it keeps unsaved edits.
  const [codeOpened, setCodeOpened] = useState(false);
  const [codeVisible, setCodeVisible] = useState(false);
  const [editorVersion, setEditorVersion] = useState(0);
  const handlerPath = activeTab.data?.completion_handler_path || '';

  const toggleCode = () => {
    setCodeOpened(true);
    setCodeVisible((prev) => !prev);
  };

  useEffect(() => {
    let active = true;

    fetch(`${apiUrl}/workspace/python-handler-files`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((files) => {
        if (active) setHandlerFiles(files);
      })
      .catch((error) => {
        console.error('Error loading completion handler files:', error);
        if (active) setHandlerFiles([]);
      });

    return () => {
      active = false;
    };
  }, [apiUrl]);

  const setCompletionHandlerPath = (path) => {
    updateTabFileData(activeTab.id, { completion_handler_path: path });
  };

  const downloadCompletionHandler = async () => {
    if (!handlerPath) return;

    try {
      const response = await fetch(
        `${apiUrl}/workspace/download-python-handler?path=${encodeURIComponent(handlerPath)}`
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const blobUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = handlerPath.split('/').pop();
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (error) {
      notify.error(t(locale, 'common.handlerDownloadFailed'), error);
    }
  };

  const deleteCompletionHandler = async () => {
    if (!handlerPath) return;

    const confirmed = await confirmDialog({
      title: t(locale, 'common.handlerDeleteTitle'),
      message: `${handlerPath}\n\n${t(locale, 'common.handlerDeleteHint')}`,
      confirmText: t(locale, 'common.delete'),
      danger: true
    });
    if (!confirmed) return;

    try {
      const response = await fetch(
        `${apiUrl}/workspace/delete-python-handler?path=${encodeURIComponent(handlerPath)}`,
        { method: 'DELETE' }
      );
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.detail || `HTTP ${response.status}`);
      }

      const filesResponse = await fetch(`${apiUrl}/workspace/python-handler-files`);
      if (!filesResponse.ok) throw new Error(`HTTP ${filesResponse.status}`);
      setHandlerFiles(await filesResponse.json());
      setCompletionHandlerPath('');
      notify.success(t(locale, 'common.handlerDeleted'));
    } catch (error) {
      notify.error(t(locale, 'common.handlerDeleteFailed'), error);
    }
  };

  const uploadCompletionHandler = async () => {
    if (!handlerUploadFile) {
      notify.warning(t(locale, 'common.handlerSelectFile'));
      return;
    }

    const upload = async (overwrite) => {
      const formData = new FormData();
      formData.append('file', handlerUploadFile);
      formData.append('relative_path', handlerUploadFile.name);
      formData.append('overwrite', overwrite ? 'true' : 'false');

      return fetch(`${apiUrl}/workspace/upload-python-handler`, {
        method: 'POST',
        body: formData
      });
    };

    try {
      let response = await upload(false);
      let result = await response.json();

      if (response.status === 409) {
        const overwrite = await confirmDialog({
          title: t(locale, 'common.handlerOverwriteTitle'),
          message: `${handlerUploadFile.name}\n\n${t(locale, 'common.handlerOverwriteHint')}`,
          confirmText: t(locale, 'common.overwrite')
        });
        if (!overwrite) return;
        response = await upload(true);
        result = await response.json();
      }

      if (!response.ok) {
        throw new Error(result.detail || `HTTP ${response.status}`);
      }

      const filesResponse = await fetch(`${apiUrl}/workspace/python-handler-files`);
      if (!filesResponse.ok) throw new Error(`HTTP ${filesResponse.status}`);
      setHandlerFiles(await filesResponse.json());
      setCompletionHandlerPath(result.path);
      setHandlerUploadFile(null);
      setEditorVersion((version) => version + 1);
      notify.success(t(locale, 'common.handlerUploaded'));
    } catch (error) {
      notify.error(t(locale, 'common.handlerUploadFailed'), error);
    }
  };

  return (
    <>
      <ProcessChainToolbar
        activeTab={activeTab}
        activeChainId={activeChainId}
        apiUrl={apiUrl}
        isChainMonitoring={isChainMonitoring}
        addNode={addNode}
        handleApplyToStore={handleApplyToStore}
        saveFlow={saveFlow}
        runFlow={runFlow}
        onOpenNotifications={() => setNotificationsModalOpen(true)}
      />

      <div
        style={{
          position: 'absolute',
          top: 15,
          right: 15,
          zIndex: 5,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end'
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: 'var(--button-area)',
            padding: '8px',
            borderRadius: '5px',
            border: '1px solid var(--border)'
          }}
        >
          {!activeChainId ? (
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
              Save chain before cron setup
            </span>
          ) : (
            <>
              <span
                style={{
                  fontSize: '12px',
                  color: chainSchedule?.enabled ? 'var(--success-text)' : 'var(--text-muted)'
                }}
              >
                {chainSchedule?.configured
                  ? chainSchedule.enabled
                    ? 'Cron active'
                    : 'Cron paused'
                  : 'Cron not configured'}
              </span>

              <input
                value={cronExpr}
                onChange={(e) => setCronExpr(e.target.value)}
                placeholder="0 2 * * *"
                style={{
                  width: '120px',
                  padding: '4px',
                  background: 'var(--workspace-bg)',
                  color: 'var(--text)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: '3px'
                }}
              />

              <button className="belt-action" onClick={saveCron} disabled={cronLoading}>
                <TopbarIcon icon="save" size={16} />
                {t(locale, 'common.save')}
              </button>

              {chainSchedule?.enabled ? (
                <button className="belt-action" onClick={pauseCron} disabled={cronLoading}>
                  <TopbarIcon icon="pause" size={16} />
                  {t(locale, 'common.pause')}
                </button>
              ) : (
                <button className="belt-action" onClick={enableCron} disabled={cronLoading}>
                  <TopbarIcon icon="run" size={16} />
                  {t(locale, 'common.cron')}
                </button>
              )}
            </>
          )}
        </div>

        {chainSchedule?.enabled && chainSchedule?.next_run_at && (
          <div
            style={{
              marginTop: '3px',
              fontSize: '12px',
              color: 'var(--text-muted)',
              whiteSpace: 'nowrap'
            }}
          >
            Next run at: {new Date(chainSchedule.next_run_at).toLocaleString()}
          </div>
        )}

      </div>

      {(notificationsModalOpen || codeOpened) && (
        <div
          role="presentation"
          onClick={() => setNotificationsModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            display: notificationsModalOpen && !isChainMonitoring ? 'flex' : 'none',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="notifications-modal-title"
            onClick={(event) => event.stopPropagation()}
            style={{
              width: codeVisible && handlerPath ? 'min(1100px, 100%)' : 'min(620px, 100%)',
              maxHeight: '100%',
              overflowY: 'auto',
              boxSizing: 'border-box',
              padding: '20px',
              border: '1px solid var(--border)',
              borderRadius: '6px',
              background: 'var(--canvas-bg)',
              color: 'var(--text)',
              boxShadow: '0 12px 36px rgba(0, 0, 0, 0.35)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
              <h2 id="notifications-modal-title" style={{ margin: 0, fontSize: '18px' }}>
                Notifications
              </h2>
              <button
                type="button"
                className="belt-icon-button"
                onClick={() => setNotificationsModalOpen(false)}
                aria-label="Close notifications"
              >
                ×
              </button>
            </div>

            <label htmlFor="completion-handler" style={{ display: 'block', marginBottom: '8px' }}>
              Completion handler:
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <select
                id="completion-handler"
                value={handlerPath}
                onChange={(event) => setCompletionHandlerPath(event.target.value)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '7px',
                  background: 'var(--input-bg)',
                  color: 'var(--text)',
                  border: '1px solid var(--border-strong)'
                }}
              >
                <option value="">None</option>
                {handlerFiles.map((file) => (
                  <option key={file.path} value={file.path}>{file.path}</option>
                ))}
              </select>
              <button
                type="button"
                className="belt-action"
                onClick={downloadCompletionHandler}
                disabled={!handlerPath}
              >
                <TopbarIcon icon="download" size={16} />
                Download
              </button>
              <button
                type="button"
                className="belt-action belt-action-danger"
                onClick={deleteCompletionHandler}
                disabled={!handlerPath}
              >
                <TopbarIcon icon="trash" size={16} />
                Delete
              </button>
              <button
                type="button"
                className="belt-action"
                onClick={toggleCode}
                disabled={!handlerPath}
              >
                {codeVisible ? 'Hide code' : 'Code'}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <input
                type="file"
                accept=".py"
                onChange={(event) => setHandlerUploadFile(event.target.files?.[0] || null)}
                style={{ flex: 1, minWidth: 0, color: 'var(--text)', fontSize: '12px' }}
              />
              <button
                type="button"
                className="belt-action belt-action-primary"
                onClick={uploadCompletionHandler}
              >
                <TopbarIcon icon="upload" size={16} />
                Upload
              </button>
            </div>

            {codeOpened && (
              <div style={{ display: codeVisible ? 'block' : 'none' }}>
                <PythonScriptEditor
                  key={editorVersion}
                  scriptPath={handlerPath}
                  apiUrl={apiUrl}
                  endpoint="python-handler-file-content"
                  height="50vh"
                />
              </div>
            )}
          </section>
        </div>
      )}

      {chainSettingsNode && (
        <div
          style={{
            position: 'absolute',
            top: 95,
            right: 15,
            width: 320,
            zIndex: 7,
            background: 'var(--canvas-bg)',
            border: '1px solid var(--border)',
            borderRadius: '5px',
            color: 'var(--text)',
            padding: '12px'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <span style={{ color: 'var(--text-muted)' }}>{chainSettingsNode.id}</span>
            <button
              type="button"
              onClick={onCloseNodeSettings}
              aria-label="Close node settings"
              title="Close"
              style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '18px' }}
            >
              ×
            </button>
          </div>

          <label style={{ display: 'block', marginBottom: '8px' }}>Process type:</label>
          <select
            value={chainSettingsNode.data?.step_type || 'flow'}
            onChange={(event) => updateNodeData(chainSettingsNode.id, 'step_type', event.target.value)}
            style={{ width: '100%', boxSizing: 'border-box', padding: '8px', marginBottom: '16px', background: 'var(--input-bg)', color: 'var(--text)', border: '1px solid var(--border-strong)' }}
          >
            <option value="flow">flow</option>
          </select>

          <label style={{ display: 'block', marginBottom: '8px' }}>ID:</label>
          <input
            type="text"
            value={chainSettingsNode.data?.flow_id || ''}
            onChange={(event) => updateNodeData(chainSettingsNode.id, 'flow_id', event.target.value)}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '8px',
              marginBottom: '16px',
              background: 'var(--input-bg)',
              color: 'var(--text)',
              border: '1px solid var(--border-strong)'
            }}
          />

          <button
            type="button"
            className="belt-action belt-action-primary"
            onClick={onCloseNodeSettings}
          >
            <TopbarIcon icon="check" size={16} />
            Apply
          </button>
        </div>
      )}

      {isChainMonitoring && (
        <div
          style={{
            position: 'absolute',
            top: 70,
            left: 15,
            bottom: 135,
            width: 260,
            zIndex: 6,
            background: 'var(--canvas-bg)',
            border: '1px solid var(--border)',
            borderRadius: '5px',
            color: 'var(--text)',
            padding: '8px'
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 8 }}>
            Chain Runs
          </div>

          <ChainRunsArchive
            activeTabId={activeTab.id}
            activeChainId={activeChainId}
            chainMonitorState={chainMonitorState}
            setChainMonitorState={setChainMonitorState}
            apiUrl={apiUrl}
          />
        </div>
      )}

      <ProcessChainCanvas
        mode={isChainMonitoring ? 'monitoring' : 'modeling'}
        displayedNodes={displayedNodes}
        displayedEdges={displayedEdges}
        flowStatusById={flowStatusById}
        activeTab={activeTab}
        savedFlows={savedFlows}
        connections={connections}
        readOnly={isReadOnlyCanvas}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDoubleClick={onNodeDoubleClick}
        onNodeSettings={onNodeSettings}
        apiUrl={apiUrl}
        chainRunId={chainMonitorState?.selectedRunId}
      />
    </>
  );
}