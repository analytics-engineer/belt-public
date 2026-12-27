import React, { useState, useEffect } from 'react';
import useStore from './store';
import { t } from './i18n';
import { confirmDialog, notify } from './Components/Feedback';

import {
  normalizeConnectionType,
  getSelectedConnection
} from './nodeSettings/connectionTypes';
import PostgresTargetFields from './nodeSettings/fields/PostgresTargetFields';
import ClickHouseTargetFields from './nodeSettings/fields/ClickHouseTargetFields';
import PostgresSourceFields from './nodeSettings/fields/PostgresSourceFields';
import PythonSourceFields from './nodeSettings/fields/PythonSourceFields';
import FileSourceFields, { pickedRelativePath } from './nodeSettings/fields/FileSourceFields';
import PostgresTransformationSourceFields from './nodeSettings/fields/PostgresTransformationSourceFields';
import PostgresTransformationTargetFields from './nodeSettings/fields/PostgresTransformationTargetFields';
import ClickHouseTransformationSourceFields from './nodeSettings/fields/ClickHouseTransformationSourceFields';
import ClickHouseTransformationTargetFields from './nodeSettings/fields/ClickHouseTransformationTargetFields';
import SqlEditor from './nodeSettings/fields/SqlEditor';
import UniversalTable from './UniversalTable';
import { TopbarIcon } from './TopbarButton';

const NodeSettings = ({ activeTab, connections }) => {
  const {
    tabs,
    updateNodeInFlow,
    locale,
    nodeSettingsSqlPreview,
    setNodeSettingsSqlPreview
  } = useStore();

  // 1. Ищем родительский поток в сторе, а не в пропсах
  const parentFlow = tabs.find(t => t.id === activeTab.parentFlowId);

  // 2. Ищем ноду внутри данных этого потока
  const node = parentFlow?.data?.nodes?.find(n => n.id === activeTab.nodeId);

  // 3. Локальный стейт для формы
  const [formData, setFormData] = useState(node ? node.data : {});
  const [pythonFiles, setPythonFiles] = useState([]);
  const [pythonUploadFile, setPythonUploadFile] = useState(null);
  const [loadingTargetColumns, setLoadingTargetColumns] = useState(false);
  const [loadingColumns, setLoadingColumns] = useState(false);
  const sqlPreviewState = nodeSettingsSqlPreview[activeTab.id] || {
    rows: [],
    open: false,
    loading: false,
    error: ''
  };
  const {
    rows: sqlPreviewRows,
    open: sqlPreviewOpen,
    loading: sqlPreviewLoading,
    error: sqlPreviewError
  } = sqlPreviewState;

  const updateSqlPreview = (patch) => {
    setNodeSettingsSqlPreview(activeTab.id, patch);
  };

  // csv/excel source: files picked on the computer, uploaded to stage on Apply.
  const [pendingFiles, setPendingFiles] = useState([]);
  const [filePreview, setFilePreview] = useState({ open: false, loading: false, error: '', rows: [] });
  const [sheetOptions, setSheetOptions] = useState([]);
  const [loadingFileColumns, setLoadingFileColumns] = useState(false);

  // Results of the target tests preview: one entry per "-- @test" query.
  const [testsPreview, setTestsPreview] = useState({ open: false, loading: false, error: '', results: [] });

  // Важно: если нода в сторе обновилась, синхронизируем локальный стейт
  useEffect(() => {
    if (node) {
      setFormData(node.data);
    }
  }, [node]);

  useEffect(() => {
    const selected = connections.find(
      (c) => String(c.id) === String(formData.connection_id)
    );

    if (normalizeConnectionType(selected?.connection_type) !== 'python') {
      setPythonFiles([]);
      return;
    }

    const apiUrl = ["3000", "5173"].includes(window.location.port)
      ? `http://${window.location.hostname}:8000`
      : "/api";

    fetch(`${apiUrl}/workspace/python-files`)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.json();
      })
      .then((data) => setPythonFiles(data))
      .catch((e) => {
        console.error("Error loading python files:", e);
        setPythonFiles([]);
      });
  }, [formData.connection_id, connections]);

  if (!node) return <div style={{ padding: '20px', color: 'var(--text)' }}>Node not found or flow closed</div>;

  const handleChange = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleApply = async () => {
    let data = formData;

    if (isFileSource && pendingFiles.length) {
      try {
        data = { ...formData, ...(await uploadPendingFiles()) };
        setFormData(data);
        setPendingFiles([]);
      } catch (e) {
        notify.error(t(locale, 'common.fileUploadFailed'), e);
        return;
      }
    }

    updateNodeInFlow(activeTab.parentFlowId, activeTab.nodeId, data);
    notify.success(t(locale, 'common.nodeApplied'));
  };

  const readJsonResponse = async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
    return data;
  };

  // Uploads picked files to stage/<uuid>; returns node fields to store.
  const uploadPendingFiles = async () => {
    const fd = new FormData();
    pendingFiles.forEach((file) => {
      fd.append('files', file);
      fd.append('paths', pickedRelativePath(file));
    });

    const result = await readJsonResponse(
      await fetch(`${getApiUrl()}/stage/upload`, { method: 'POST', body: fd })
    );

    return {
      stage_id: result.stage_id,
      stage_folder: pendingFiles[0].webkitRelativePath?.split('/')[0] || pendingFiles[0].name
    };
  };

  // Preview of the first file as the flow will read it: picked file (in memory) or stage.
  const CSV_PREVIEW_BYTES = 1024 * 1024;

  const fetchFilePreview = async () => {
    const params = {
      file_format: fileFormat,
      sheet: formData.sheet || '',
      range: formData.range || '',
      delimiter: formData.delimiter || '',
      encoding: formData.encoding || ''
    };

    if (pendingFiles.length) {
      const file = pendingFiles[0];
      const truncated = fileFormat === 'csv' && file.size > CSV_PREVIEW_BYTES;
      const fd = new FormData();
      fd.append('file', truncated ? file.slice(0, CSV_PREVIEW_BYTES) : file);
      fd.append('name', pickedRelativePath(file));
      fd.append('file_format', params.file_format);
      fd.append('sheet', params.sheet);
      fd.append('range', params.range);
      fd.append('delimiter', params.delimiter);
      fd.append('encoding', params.encoding);
      fd.append('truncated', truncated ? 'true' : 'false');

      return readJsonResponse(await fetch(`${getApiUrl()}/stage/preview`, { method: 'POST', body: fd }));
    }

    if (formData.stage_id) {
      return readJsonResponse(await fetch(`${getApiUrl()}/stage/${formData.stage_id}/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      }));
    }

    throw new Error('Select folder or file');
  };

  const applyPreviewResult = (result) => {
    handleChange('columns', result.columns.join(', '));
  };

  const handleFilePreview = async () => {
    setFilePreview({ open: true, loading: true, error: '', rows: [] });

    try {
      const result = await fetchFilePreview();
      applyPreviewResult(result);
      setFilePreview({ open: true, loading: false, error: '', rows: result.rows });
    } catch (e) {
      setFilePreview({ open: true, loading: false, error: e.message, rows: [] });
    }
  };

  const handleLoadFileColumns = async () => {
    if (loadingFileColumns) return;
    setLoadingFileColumns(true);

    try {
      applyPreviewResult(await fetchFilePreview());
    } catch (e) {
      notify.error(t(locale, 'common.columnsLoadFailed'), e);
    } finally {
      setLoadingFileColumns(false);
    }
  };

  const handlePreviewSql = async () => {
    updateSqlPreview({ rows: [], error: '', open: true, loading: false });

    const connectionId = transformOutputNode?.data?.connection_id;
    if (!connectionId) {
      updateSqlPreview({ error: 'Для transformation не выбрано целевое подключение' });
      return;
    }

    if (transformSqlDialect !== 'postgres') {
      updateSqlPreview({ error: 'SQL preview с pre-hook пока поддерживается только для PostgreSQL' });
      return;
    }

    if (!String(formData.sql || '').trim()) {
      updateSqlPreview({ error: 'SQL-запрос пуст' });
      return;
    }

    updateSqlPreview({ loading: true });

    try {
      const response = await fetch(`${getApiUrl()}/transformation/preview-sql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connection_id: Number(connectionId),
          connection_type: transformSqlDialect,
          sql: formData.sql
        })
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.detail || `HTTP ${response.status}`);
      }

      updateSqlPreview({ rows: Array.isArray(result.rows) ? result.rows : [] });
    } catch (error) {
      updateSqlPreview({ rows: [], error: error.message || 'Ошибка выполнения SQL preview' });
    } finally {
      updateSqlPreview({ loading: false });
    }
  };

  const getApiUrl = () =>
    ["3000", "5173"].includes(window.location.port)
      ? `http://${window.location.hostname}:8000`
      : "/api";

  // Same splitting rule as the backend (myetl/parser/flow_tests.py).
  const splitTargetTests = (testsSql) =>
    String(testsSql || '')
      .split(/^[ \t]*--[ \t]*@test[ \t]*$/m)
      .map((sql) => sql.trim().replace(/;+$/, '').trim())
      .filter(Boolean);

  const handleTestTargetSql = async () => {
    setTestsPreview({ open: true, loading: false, error: '', results: [] });

    if (!formData.connection_id) {
      setTestsPreview((prev) => ({ ...prev, error: 'Не выбрано подключение цели' }));
      return;
    }

    if (connectionType !== 'postgres') {
      setTestsPreview((prev) => ({ ...prev, error: 'Тест SQL пока поддерживается только для PostgreSQL' }));
      return;
    }

    const tests = splitTargetTests(formData.tests);
    if (!tests.length) {
      setTestsPreview((prev) => ({ ...prev, error: 'Тесты не заданы' }));
      return;
    }

    setTestsPreview((prev) => ({ ...prev, loading: true }));

    const results = [];
    for (let i = 0; i < tests.length; i += 1) {
      try {
        const response = await fetch(`${getApiUrl()}/transformation/preview-sql`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            connection_id: Number(formData.connection_id),
            connection_type: connectionType,
            sql: tests[i]
          })
        });
        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.detail || `HTTP ${response.status}`);
        }

        results.push({ number: i + 1, rows: Array.isArray(result.rows) ? result.rows : [], error: '' });
      } catch (error) {
        results.push({ number: i + 1, rows: [], error: error.message || 'Ошибка выполнения SQL' });
      }

      setTestsPreview((prev) => ({ ...prev, results: [...results] }));
    }

    setTestsPreview((prev) => ({ ...prev, loading: false }));
  };

  const reloadPythonFiles = async () => {
    const res = await fetch(`${getApiUrl()}/workspace/python-files`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    setPythonFiles(data);
    return data;
  };

  const handleUploadPythonFile = async () => {
    if (!pythonUploadFile) {
      notify.warning(t(locale, 'common.fileSelectPython'));
      return;
    }

    const apiUrl = ["3000", "5173"].includes(window.location.port)
      ? `http://${window.location.hostname}:8000`
      : "/api";

    const upload = async (overwrite) => {
      const fd = new FormData();
      fd.append("file", pythonUploadFile);
      fd.append("relative_path", pythonUploadFile.name);
      fd.append("overwrite", overwrite ? "true" : "false");

      return fetch(`${apiUrl}/workspace/upload-python`, {
        method: "POST",
        body: fd
      });
    };

    try {
      let res = await upload(false);
      let data = await res.json();

      if (res.status === 409) {
        const ok = await confirmDialog({
          title: t(locale, 'common.fileOverwriteTitle'),
          message: `${pythonUploadFile.name}\n\n${t(locale, 'common.fileOverwriteHint')}`,
          confirmText: t(locale, 'common.overwrite')
        });
        if (!ok) return;

        res = await upload(true);
        data = await res.json();
      }

      if (!res.ok) {
        throw new Error(data.detail || `HTTP ${res.status}`);
      }

      const listRes = await fetch(`${apiUrl}/workspace/python-files`);
      const listData = await listRes.json();
      setPythonFiles(listData);

      handleChange("script_path", data.path);

      notify.success(t(locale, 'common.fileUploaded'));
    } catch (e) {
      notify.error(t(locale, 'common.fileUploadFailed'), e);
    }
  };

  const TIMEZONES = [
    'UTC',
    'Europe/London',
    'Europe/Berlin',
    'Europe/Moscow',
    'Asia/Yekaterinburg',
    'Asia/Novosibirsk',
    'Asia/Vladivostok'
  ];

  const handleLoadColumns = async () => {
    if (loadingColumns) return;

    if (!formData.connection_id || !formData.table_name) {
      notify.warning(t(locale, 'common.columnsSourceEmpty'));
      return;
    }

    setLoadingColumns(true);

    try {
      const apiUrl = ["3000", "5173"].includes(window.location.port)
        ? `http://${window.location.hostname}:8000`
        : "/api";

      const res = await fetch(`${apiUrl}/connections/${formData.connection_id}/columns`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          schema_name: formData.schema_name || null,
          table_name: formData.table_name || null
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }

      const columns = await res.json();

      if (!Array.isArray(columns)) {
        throw new Error("Backend returned not array");
      }

      const filteredColumns = columns.filter(
        col => !["tech_request_id", "tech_batch_id"].includes(String(col).toLowerCase())
      );

      if (!filteredColumns.length) {
        notify.warning(t(locale, 'common.columnsNotFound'));
        return;
      }

      handleChange("columns", filteredColumns.join(", "));
    } catch (e) {
      notify.error(t(locale, 'common.columnsLoadFailed'), e);
    } finally {
      setTimeout(() => setLoadingColumns(false), 500);
    }
  };

  const handleLoadTargetColumns = async () => {
    if (loadingTargetColumns) return;

    if (!formData.connection_id || !formData.target_table) {
      notify.warning(t(locale, 'common.columnsTargetEmpty'));
      return;
    }

    setLoadingTargetColumns(true);

    try {
      const apiUrl = ["3000", "5173"].includes(window.location.port)
        ? `http://${window.location.hostname}:8000`
        : "/api";

      const res = await fetch(`${apiUrl}/connections/${formData.connection_id}/columns`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          schema_name: formData.schema_name || null,
          table_name: formData.target_table || null
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }

      const columns = await res.json();

      console.log("LOAD COLUMNS RESPONSE:", columns);

      if (!Array.isArray(columns)) {
        throw new Error("Backend returned not array");
      }

      const filteredColumns = columns.filter(
        col => !["tech_request_id", "tech_batch_id"].includes(String(col).toLowerCase())
      );

      if (!filteredColumns.length) {
        notify.warning(t(locale, 'common.columnsNotFound'));
        return;
      }

      handleChange("columns", filteredColumns.join(", "));
    } catch (e) {
      notify.error(t(locale, 'common.columnsLoadFailed'), e);
    } finally {
      setLoadingTargetColumns(false);
    }
  };

  const selectedConnection = getSelectedConnection(connections, formData.connection_id);
  const connectionType = normalizeConnectionType(selectedConnection?.connection_type);

  const isInputNode = node?.type === 'input';
  const isOutputNode = node?.type === 'output';

  const showConnection = !(
    activeTab?.flow_type === 'process_chain' ||
    (
      activeTab?.flow_type === 'transformation' &&
      node?.type === 'default'
    )
  );

  const isPostgresSource = isInputNode && connectionType === 'postgres';
  const isPythonSource = isInputNode && connectionType === 'python';
  const isFileSource = isInputNode && connectionType === 'file';
  const fileFormat = formData.file_format || 'csv';

  const isPostgresTarget = isOutputNode && connectionType === 'postgres';
  const isClickHouseTarget = isOutputNode && connectionType === 'clickhouse';
  const isClickHouseSource = isInputNode && connectionType === 'clickhouse';

  const isTargetWithTests =
    (isPostgresTarget || isClickHouseTarget) &&
    ['integration', 'transformation'].includes(activeTab?.flow_type);

  // SQL dialect for the transform node's editor is driven by the flow's target connection.
  const transformOutputNode = parentFlow?.data?.nodes?.find((n) => n.type === 'output');
  const transformOutputConnection = getSelectedConnection(connections, transformOutputNode?.data?.connection_id);
  const transformSqlDialect = normalizeConnectionType(transformOutputConnection?.connection_type);

  const allowPythonConnection =
    activeTab?.flow_type === 'integration' && node?.type === 'input';

  const allowClickhouseConnection =
    activeTab?.flow_type === 'integration' && node?.type === 'input';

  const connectionOptions = connections.filter((c) => {
    const type = normalizeConnectionType(c.connection_type);

    if (type === 'python' && !allowPythonConnection) return false;
    if (type === 'file' && !allowPythonConnection) return false;
    if (type === 'clickhouse' && allowClickhouseConnection) return false;

    return true;
  });

  const handleDownloadPythonFile = async () => {
    if (!formData.script_path) {
      notify.warning(t(locale, 'common.fileSelectPython'));
      return;
    }

    try {
      const response = await fetch(
        `${getApiUrl()}/workspace/download-python?path=${encodeURIComponent(formData.script_path)}`
      );

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');

      link.href = url;
      link.download = formData.script_path.split('/').pop() || 'python-file.py';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    } catch (error) {
      notify.error(t(locale, 'common.fileDownloadFailed'), error);
    }
  };

  const handleDeletePythonFile = async () => {
    if (!formData.script_path) {
      notify.warning(t(locale, 'common.fileSelectPython'));
      return;
    }

    const ok = await confirmDialog({
      title: t(locale, 'common.fileDeleteTitle'),
      message: `${formData.script_path}\n\n${t(locale, 'common.fileDeleteHint')}`,
      confirmText: t(locale, 'common.delete'),
      danger: true
    });

    if (!ok) return;

    try {
      const res = await fetch(
        `${getApiUrl()}/workspace/delete-python?path=${encodeURIComponent(formData.script_path)}`,
        { method: "DELETE" }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.detail || `HTTP ${res.status}`);
      }

      const listRes = await fetch(`${getApiUrl()}/workspace/python-files`);
      const listData = await listRes.json();
      setPythonFiles(listData);

      handleChange("script_path", "");

      notify.success(t(locale, 'common.fileDeleted'));
    } catch (e) {
      notify.error(t(locale, 'common.fileDeleteFailed'), e);
    }
  };

  const getFlowTypeName = (type) => {
    const names = {
      integration: 'Integration',
      transformation: 'Transformation',
      process_chain: 'Process Chain',
      'process-chain': 'Process Chain',
      chain: 'Process Chain'
    };

    if (!type) return '';

    return names[type] || type.charAt(0).toUpperCase() + type.slice(1);
  };

  const activeFlowTypeName = getFlowTypeName(
    activeTab?.flow_type || activeTab?.type
  );



  return (
    <div style={{ position: 'relative', padding: '15px', width: '100%', height: '100%', maxWidth: 'none', boxSizing: 'border-box', overflowY: 'auto', color: 'var(--text)' }}>
      <div className="belt-panel" style={{ width: 'fit-content' }}>
        <button
          onClick={handleApply}
          className="belt-action belt-action-primary"
        >
          <TopbarIcon icon="check" size={16} />
          {t(locale, 'common.apply')}
        </button>
        {isFileSource && activeTab.flow_type === 'integration' && (
          <>
            <div style={{ width: '1px', background: 'var(--border)', height: '20px', margin: '0 2px' }}></div>
            <button
              type="button"
              onClick={handleFilePreview}
              disabled={filePreview.loading}
              className="belt-action"
            >
              <TopbarIcon icon="details" size={16} />
              Preview
            </button>
          </>
        )}
        {activeTab.flow_type === 'transformation' && node?.type === 'default' && (
          <div style={{ width: '1px', background: 'var(--border)', height: '20px', margin: '0 2px' }}></div>
        )}
        {activeTab.flow_type === 'transformation' && node?.type === 'default' && (
          <button
            type="button"
            onClick={handlePreviewSql}
            disabled={sqlPreviewLoading}
            className="belt-action"
          >
            <TopbarIcon icon="run" size={16} />
            {sqlPreviewLoading ? t(locale, 'common.sqlExecuting') : t(locale, 'common.sqlTest')}
          </button>
        )}
      </div>

      <div style={{ margin: '20px 0 15px' }}> <span style={{ fontWeight: '600' }}>{activeFlowTypeName}: </span> {parentFlow?.title} <span>➜</span> {node.data.label}</div>

      {showConnection && (
        <div style={{ marginBottom: '20px', width: '600px' }}>
          <label style={{ display: 'block', marginBottom: '8px' }}>Connection:</label>
          <select
            value={formData.connection_id || ''}
            onChange={(e) => handleChange('connection_id', e.target.value)}
            style={{
              width: '100%',
              padding: '8px',
              background: 'var(--input-bg)',
              color: 'var(--text)',
              border: '1px solid var(--border-strong)'
            }}
          >
            <option value="">Select connection...</option>
            {connectionOptions.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      )}

      {activeTab.flow_type === 'process_chain' && (
        <>
          <div style={{
            display: 'grid', gridTemplateColumns: '600px 600px', gap: '40px', alignItems: 'start'
          }}>
            <div>
              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', marginBottom: '8px' }}>
                  Process type:
                </label>
                <select
                  value={formData.step_type || 'flow'}
                  onChange={(e) => handleChange('step_type', e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px',
                    background: 'var(--input-bg)',
                    color: 'var(--text)',
                    border: '1px solid var(--border-strong)'
                  }}
                >
                  <option value="flow">flow</option>
                </select>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', marginBottom: '8px' }}>
                  Flow ID:
                </label>
                <input
                  type="text"
                  value={formData.flow_id || ''}
                  onChange={(e) => handleChange('flow_id', e.target.value)}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '8px',
                    background: 'var(--input-bg)',
                    color: 'var(--text)',
                    border: '1px solid var(--border-strong)'
                  }}
                />
              </div>
            </div>
          </div>
        </>
      )}

      {activeTab.flow_type === 'transformation' && node?.type === 'input' && (
        <>
          {isPostgresSource && (
            <PostgresTransformationSourceFields
              formData={formData}
              handleChange={handleChange}
            />
          )}
          {isClickHouseSource && (
            <ClickHouseTransformationSourceFields
              formData={formData}
              handleChange={handleChange}
            />
          )}
        </>
      )}

      {activeTab.flow_type === 'transformation' && node?.type === 'default' && (
        <>
          <div style={{ marginBottom: '20px' }}>
            <SqlEditor
              value={formData.sql || ''}
              onChange={(value) => handleChange('sql', value)}
              connectionType={transformSqlDialect}
              label={t(locale, 'common.sqlQuery')}
            />
            <span style={{ color: 'var(--text-muted)', fontFamily: 'monospace' }}>
              {`Use condition {where_cond_source} for every batch. For example: SELECT * FROM public.sales WHERE {where_cond_source}`}
            </span>
            {sqlPreviewOpen && (
              <div style={{ marginTop: '15px', border: '1px solid var(--border)', padding: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <span>{t(locale, 'common.sqlResult')}</span>
                  <button
                    type="button"
                    onClick={() => {
                      updateSqlPreview({ open: false, rows: [], error: '', loading: false });
                    }}
                    aria-label={t(locale, 'common.closeSqlResult')}
                    title={t(locale, 'common.close')}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text)',
                      fontSize: '20px',
                      cursor: 'pointer',
                      lineHeight: 1
                    }}
                  >
                    ×
                  </button>
                </div>
                {sqlPreviewError && (
                  <div style={{ color: 'var(--danger, #ff6b6b)', marginBottom: '10px', whiteSpace: 'pre-wrap' }}>
                    {sqlPreviewError}
                  </div>
                )}
                {!sqlPreviewError && (
                  <UniversalTable
                    externalRows={sqlPreviewRows}
                    externalLoading={sqlPreviewLoading}
                  />
                )}
              </div>
            )}
          </div>
        </>
      )
      }

      {activeTab.flow_type === 'transformation' && node?.type === 'output' && (
        <>
          {isPostgresTarget && (
            <PostgresTransformationTargetFields
              formData={formData}
              handleChange={handleChange}
              handleLoadTargetColumns={handleLoadTargetColumns}
              loadingTargetColumns={loadingTargetColumns}
            />
          )}
          {isClickHouseTarget && (
            <ClickHouseTransformationTargetFields
              formData={formData}
              handleChange={handleChange}
              handleLoadTargetColumns={handleLoadTargetColumns}
              loadingTargetColumns={loadingTargetColumns}
            />
          )}
        </>
      )}

      {activeTab.flow_type === 'integration' && node?.type === 'input' && (
        <>
          {isPostgresSource && (
            <PostgresSourceFields
              formData={formData}
              handleChange={handleChange}
              handleLoadColumns={handleLoadColumns}
              loadingColumns={loadingColumns}
              TIMEZONES={TIMEZONES}
            />
          )}

          {isPythonSource && (
            <PythonSourceFields
              formData={formData}
              handleChange={handleChange}
              pythonFiles={pythonFiles}
              setPythonUploadFile={setPythonUploadFile}
              handleUploadPythonFile={handleUploadPythonFile}
              handleDownloadPythonFile={handleDownloadPythonFile}
              handleDeletePythonFile={handleDeletePythonFile}
              apiUrl={getApiUrl()}
              TIMEZONES={TIMEZONES}
            />
          )}

          {isFileSource && (
            <FileSourceFields
              formData={formData}
              handleChange={handleChange}
              fileFormat={fileFormat}
              apiUrl={getApiUrl()}
              pendingFiles={pendingFiles}
              setPendingFiles={setPendingFiles}
              sheetOptions={sheetOptions}
              setSheetOptions={setSheetOptions}
              handleLoadColumns={handleLoadFileColumns}
              loadingColumns={loadingFileColumns}
            />
          )}

          {isFileSource && filePreview.open && (
            <div style={{ marginTop: '15px', border: '1px solid var(--border)', padding: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <span>Preview</span>
                <button
                  type="button"
                  onClick={() => setFilePreview({ open: false, loading: false, error: '', rows: [] })}
                  title={t(locale, 'common.close')}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text)',
                    fontSize: '20px',
                    cursor: 'pointer',
                    lineHeight: 1
                  }}
                >
                  ×
                </button>
              </div>
              {filePreview.error && (
                <div style={{ color: 'var(--danger, #ff6b6b)', marginBottom: '10px', whiteSpace: 'pre-wrap' }}>
                  {filePreview.error}
                </div>
              )}
              {!filePreview.error && (
                <UniversalTable
                  externalRows={filePreview.rows}
                  externalLoading={filePreview.loading}
                />
              )}
            </div>
          )}
        </>
      )}

      {activeTab.flow_type === 'integration' && node?.type === 'output' && (
        <>
          {isPostgresTarget && (
            <PostgresTargetFields
              formData={formData}
              handleChange={handleChange}
              handleLoadTargetColumns={handleLoadTargetColumns}
              loadingTargetColumns={loadingTargetColumns}
              showColumns={false}
              showPostgresOptions={false}
            />
          )}

          {isClickHouseTarget && (
            <ClickHouseTargetFields
              formData={formData}
              handleChange={handleChange}
              showColumns={false}
            />
          )}
        </>
      )}

      {isTargetWithTests && (
        <div style={{ marginBottom: '20px' }}>
          <SqlEditor
            value={formData.tests || ''}
            onChange={(value) => handleChange('tests', value)}
            connectionType={connectionType}
            label={<>{t(locale, 'common.targetTests')}<span className="obligatory-notice"> - Optional</span></>}
            headerActions={(
              <button
                type="button"
                onClick={handleTestTargetSql}
                disabled={testsPreview.loading}
                className="belt-action"
              >
                <TopbarIcon icon="run" size={16} />
                {testsPreview.loading ? t(locale, 'common.sqlExecuting') : t(locale, 'common.sqlTest')}
              </button>
            )}
          />
          <span style={{ color: 'var(--text-muted)', fontFamily: 'monospace', whiteSpace: 'pre-wrap' }}>
            {'Each test starts with a line "-- @test". A test fails if its query returns rows.\nUse {where_cond_target} for the current batch. For example:\n-- @test\nSELECT * FROM public.sales WHERE {where_cond_target} AND value < 0'}
          </span>
          {testsPreview.open && (
            <div style={{ marginTop: '15px', border: '1px solid var(--border)', padding: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <span>{t(locale, 'common.sqlResult')}</span>
                <button
                  type="button"
                  onClick={() => setTestsPreview({ open: false, loading: false, error: '', results: [] })}
                  aria-label={t(locale, 'common.closeSqlResult')}
                  title={t(locale, 'common.close')}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text)',
                    fontSize: '20px',
                    cursor: 'pointer',
                    lineHeight: 1
                  }}
                >
                  ×
                </button>
              </div>
              {testsPreview.error && (
                <div style={{ color: 'var(--danger, #ff6b6b)', marginBottom: '10px', whiteSpace: 'pre-wrap' }}>
                  {testsPreview.error}
                </div>
              )}
              {testsPreview.results.map((result) => (
                <div key={result.number} style={{ marginBottom: '15px' }}>
                  <div style={{ marginBottom: '6px', fontWeight: 600 }}>
                    {`Test ${result.number}: `}
                    {result.error
                      ? <span style={{ color: 'var(--danger, #ff6b6b)' }}>error</span>
                      : result.rows.length
                        ? <span style={{ color: 'var(--danger, #ff6b6b)' }}>{`fail (${result.rows.length} rows)`}</span>
                        : <span style={{ color: 'var(--success, #2e9e4f)' }}>pass</span>}
                  </div>
                  {result.error && (
                    <div style={{ color: 'var(--danger, #ff6b6b)', whiteSpace: 'pre-wrap' }}>
                      {result.error}
                    </div>
                  )}
                  {!result.error && result.rows.length > 0 && (
                    <UniversalTable externalRows={result.rows} externalLoading={false} />
                  )}
                </div>
              ))}
              {testsPreview.loading && <div>{t(locale, 'common.sqlExecuting')}</div>}
            </div>
          )}
        </div>
      )}
    </div >
  );
};

export default NodeSettings;