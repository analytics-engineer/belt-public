import React, { useState, useEffect, useMemo } from 'react';
import useStore from './store';
import { t } from './i18n';
import { confirmDialog, notify } from './Components/Feedback';

import {
  normalizeConnectionType,
  getSelectedConnection,
  isConnectionType
} from './nodeSettings/connectionTypes';
import PostgresTargetFields from './nodeSettings/fields/PostgresTargetFields';
import ClickHouseTargetFields from './nodeSettings/fields/ClickHouseTargetFields';
import PostgresSourceFields from './nodeSettings/fields/PostgresSourceFields';
import PythonSourceFields from './nodeSettings/fields/PythonSourceFields';
import { uploadNodeFiles } from './nodeSettings/stageUpload';
import { parseFileColumns } from './nodeSettings/fields/FileColumnsSelect';
import FileSourceFields, { pickedRelativePath } from './nodeSettings/fields/FileSourceFields';
import PostgresTransformationSourceFields from './nodeSettings/fields/PostgresTransformationSourceFields';
import PostgresTransformationTargetFields from './nodeSettings/fields/PostgresTransformationTargetFields';
import ClickHouseTransformationSourceFields from './nodeSettings/fields/ClickHouseTransformationSourceFields';
import ClickHouseTransformationTargetFields from './nodeSettings/fields/ClickHouseTransformationTargetFields';
import SqlEditor from './nodeSettings/fields/SqlEditor';
import UniversalTable from './UniversalTable';
import { TopbarIcon } from './TopbarButton';

const SQL_TEST_TYPES = ['postgres', 'clickhouse'];
const NO_FILES = [];
const CLOSED_PREVIEW = { open: false, loading: false, error: '', rows: [] };

const GroupHeader = ({ open, onToggle, children }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-expanded={open}
    style={{
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      width: '100%',
      padding: '8px 0',
      marginBottom: '15px',
      border: 'none',
      borderBottom: '1px solid var(--border)',
      background: 'transparent',
      color: 'var(--text)',
      font: 'inherit',
      cursor: 'pointer'
    }}
  >
    <TopbarIcon icon={open ? 'chevronDown' : 'chevronRight'} size={14} />
    <span>{children}</span>
  </button>
);

const NodeSettings = ({ flowTab, nodeId, connections }) => {
  const {
    updateNodeInFlow,
    locale,
    nodeSettingsSqlPreview,
    setNodeSettingsSqlPreview,
    pendingFilesByNode,
    setPendingFiles: setNodePendingFiles
  } = useStore();

  const node = flowTab.data?.nodes?.find((n) => n.id === nodeId);

  // The form edits the node in the flow directly; Save on the flow writes it to the database.
  const formData = node?.data || {};
  const previewKey = `${flowTab.id}/${nodeId}`;

  const [pythonFiles, setPythonFiles] = useState([]);
  const [pythonUploadFile, setPythonUploadFile] = useState(null);
  const [loadingTargetColumns, setLoadingTargetColumns] = useState(false);
  const [loadingColumns, setLoadingColumns] = useState(false);
  const sqlPreviewState = nodeSettingsSqlPreview[previewKey] || {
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
    setNodeSettingsSqlPreview(previewKey, patch);
  };

  // csv/excel source: files picked on the computer, uploaded to stage by the Upload button.
  // Kept in the store: Save checks them, and they survive switching between nodes.
  const pendingFiles = pendingFilesByNode[previewKey] || NO_FILES;
  const setPendingFiles = (files) => {
    setNodePendingFiles(previewKey, files);
    setFilePreview(CLOSED_PREVIEW);
  };
  const [filePreview, setFilePreview] = useState(CLOSED_PREVIEW);

  // Only the checked columns, in the order of the file: what the flow will load.
  const filePreviewRows = useMemo(() => {
    const checked = new Set(parseFileColumns(formData.columns).map((name) => name.toLowerCase()));
    const names = Object.keys(filePreview.rows[0] || {}).filter((name) => checked.has(name.trim().toLowerCase()));
    if (!names.length) return [];
    return filePreview.rows.map((row) => Object.fromEntries(names.map((name) => [name, row[name]])));
  }, [filePreview.rows, formData.columns]);

  const nothingChecked = filePreview.rows.length > 0 && !filePreviewRows.length;

  // An open preview shows the previous sheet or range: its columns no longer match the list.
  useEffect(() => {
    setFilePreview(CLOSED_PREVIEW);
  }, [formData.file_format, formData.sheet, formData.range, formData.delimiter, formData.encoding]);
  const [sheetOptions, setSheetOptions] = useState([]);

  // Results of the target tests preview: one entry per "-- @test" query.
  // The tests editor stays folded until there are tests or the user opens it.
  const hasTests = Boolean(String(formData.tests || '').trim());
  const [testsVisible, setTestsVisible] = useState(hasTests);
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [sourceSqlVisible, setSourceSqlVisible] = useState(Boolean(String(formData.source_sql || '').trim()));
  const [testsPreview, setTestsPreview] = useState({ open: false, loading: false, error: '', results: [] });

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
    updateNodeInFlow(flowTab.id, nodeId, { [field]: value });
  };

  const handleConnectionChange = (connectionId) => {
    const patch = { connection_id: connectionId };
    const connection = getSelectedConnection(connections, connectionId);

    // ClickHouse has no schema field: a schema left from Postgres would be used as the database.
    if (normalizeConnectionType(connection?.connection_type) === 'clickhouse') {
      patch.schema_name = '';
    }

    updateNodeInFlow(flowTab.id, nodeId, patch);
  };

  const handleUploadFiles = async () => {
    if (await uploadNodeFiles({ apiUrl: getApiUrl(), tabId: flowTab.id, nodeId })) {
      notify.success(t(locale, 'common.fileUploaded'));
    }
  };

  const readJsonResponse = async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
    return data;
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

  const handleFilePreview = async () => {
    setFilePreview({ open: true, loading: true, error: '', rows: [] });

    try {
      const result = await fetchFilePreview();
      setFilePreview({ open: true, loading: false, error: '', rows: result.rows });
    } catch (e) {
      setFilePreview({ open: true, loading: false, error: e.message, rows: [] });
    }
  };

  const handlePreviewSql = () => runSqlPreview({
    connectionId: transformOutputNode?.data?.connection_id,
    dialect: transformSqlDialect,
    sql: formData.sql,
    noConnectionError: 'Для transformation не выбрано целевое подключение'
  });

  const handlePreviewSourceSql = () => runSqlPreview({
    connectionId: formData.connection_id,
    dialect: connectionType,
    sql: formData.source_sql,
    noConnectionError: 'Не выбрано подключение источника'
  });

  const runSqlPreview = async ({ connectionId, dialect, sql, noConnectionError }) => {
    // The result block changes only when the answer is in, so the page doesn't jump while waiting.
    const showResult = (rows, error = '') => updateSqlPreview({ rows, error, open: true });

    if (!connectionId) {
      showResult([], noConnectionError);
      return;
    }

    if (!SQL_TEST_TYPES.includes(dialect)) {
      showResult([], 'Тест SQL поддерживается только для PostgreSQL и ClickHouse');
      return;
    }

    if (!String(sql || '').trim()) {
      showResult([], 'SQL-запрос пуст');
      return;
    }

    updateSqlPreview({ loading: true });

    try {
      const response = await fetch(`${getApiUrl()}/transformation/preview-sql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connection_id: Number(connectionId),
          connection_type: dialect,
          sql
        })
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.detail || `HTTP ${response.status}`);
      }

      showResult(Array.isArray(result.rows) ? result.rows : []);
    } catch (error) {
      showResult([], error.message || 'Ошибка выполнения SQL preview');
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

    if (!SQL_TEST_TYPES.includes(connectionType)) {
      setTestsPreview((prev) => ({ ...prev, error: 'Тест SQL поддерживается только для PostgreSQL и ClickHouse' }));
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
    flowTab?.flow_type === 'process_chain' ||
    (
      flowTab?.flow_type === 'transformation' &&
      node?.type === 'default'
    )
  );

  const isPostgresSource = isInputNode && connectionType === 'postgres';
  const isPythonSource = isInputNode && connectionType === 'python';
  const isFileSource = isInputNode && connectionType === 'file';
  const fileFormat = formData.file_format || 'csv';

  const flowInputNode = flowTab?.data?.nodes?.find((n) => n.type === 'input');
  const isFileFlow = flowTab.flow_type === 'integration'
    && isConnectionType(getSelectedConnection(connections, flowInputNode?.data?.connection_id), 'file');
  const isPostgresTarget = isOutputNode && connectionType === 'postgres';
  const isClickHouseTarget = isOutputNode && connectionType === 'clickhouse';
  const isClickHouseSource = isInputNode && connectionType === 'clickhouse';

  // Only this source has a SQL section.
  const isSqlSource = isPostgresSource && flowTab?.flow_type === 'integration';
  const hasSettingsGroup = isOutputNode || isSqlSource;

  const isTargetWithTests =
    (isPostgresTarget || isClickHouseTarget) &&
    ['integration', 'transformation'].includes(flowTab?.flow_type);

  // SQL dialect for the transform node's editor is driven by the flow's target connection.
  const transformOutputNode = flowTab?.data?.nodes?.find((n) => n.type === 'output');
  const transformOutputConnection = getSelectedConnection(connections, transformOutputNode?.data?.connection_id);
  const transformSqlDialect = normalizeConnectionType(transformOutputConnection?.connection_type);

  const allowPythonConnection =
    flowTab?.flow_type === 'integration' && node?.type === 'input';

  const allowClickhouseConnection =
    flowTab?.flow_type === 'integration' && node?.type === 'input';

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

  const sqlPreviewPanel = sqlPreviewOpen && (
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
  );

  // These forms place the connection in their own two-column grid.
  const connectionInFields = flowTab.flow_type === 'integration'
    && (isFileSource || isPostgresTarget || isClickHouseTarget);

  const connectionField = showConnection && (
    <div style={{ marginBottom: '20px', width: '600px' }}>
      <label style={{ display: 'block', marginBottom: '8px' }}>Connection:</label>
      <select
        value={formData.connection_id || ''}
        onChange={(e) => handleConnectionChange(e.target.value)}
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
  );

  return (
    <div style={{ position: 'relative', padding: '15px', width: '100%', height: '100%', maxWidth: 'none', boxSizing: 'border-box', overflowY: 'auto', color: 'var(--text)' }}>
      {isFileSource && flowTab.flow_type === 'integration' && (
        <div className="belt-panel" style={{ width: 'fit-content', marginBottom: '20px' }}>
          <button
            type="button"
            onClick={handleUploadFiles}
            disabled={!pendingFiles.length}
            className="belt-action belt-action-primary"
          >
            {t(locale, 'common.upload')}
          </button>
          <button
            type="button"
            onClick={handleFilePreview}
            disabled={filePreview.loading}
            className="belt-action"
          >
            <TopbarIcon icon="details" size={16} />
            Preview
          </button>
        </div>
      )}
      {flowTab.flow_type === 'transformation' && node.type === 'default' && (
        <div className="belt-panel" style={{ width: 'fit-content', marginBottom: '20px' }}>
          <button
            type="button"
            onClick={handlePreviewSql}
            disabled={sqlPreviewLoading}
            className="belt-action"
          >
            <TopbarIcon icon="run" size={16} />
            {sqlPreviewLoading ? t(locale, 'common.sqlExecuting') : t(locale, 'common.sqlTest')}
          </button>
        </div>
      )}

      {hasSettingsGroup && (
        <GroupHeader open={settingsOpen} onToggle={() => setSettingsOpen((open) => !open)}>
          {t(locale, 'common.nodeSettings')}
        </GroupHeader>
      )}

      {/* Hidden, not unmounted: the target fields fill in their defaults on mount. */}
      <div style={{ display: hasSettingsGroup && !settingsOpen ? 'none' : 'block' }}>
      {!connectionInFields && connectionField}

      {flowTab.flow_type === 'transformation' && node?.type === 'input' && (
        <>
          {isPostgresSource && (
            <PostgresTransformationSourceFields
              formData={formData}
              handleChange={handleChange}
              apiUrl={getApiUrl()}
            />
          )}
          {isClickHouseSource && (
            <ClickHouseTransformationSourceFields
              formData={formData}
              handleChange={handleChange}
              apiUrl={getApiUrl()}
            />
          )}
        </>
      )}

      {flowTab.flow_type === 'transformation' && node?.type === 'default' && (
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
            {sqlPreviewPanel}
          </div>
        </>
      )
      }

      {flowTab.flow_type === 'transformation' && node?.type === 'output' && (
        <>
          {isPostgresTarget && (
            <PostgresTransformationTargetFields
              formData={formData}
              handleChange={handleChange}
              handleLoadTargetColumns={handleLoadTargetColumns}
              loadingTargetColumns={loadingTargetColumns}
              apiUrl={getApiUrl()}
            />
          )}
          {isClickHouseTarget && (
            <ClickHouseTransformationTargetFields
              formData={formData}
              handleChange={handleChange}
              handleLoadTargetColumns={handleLoadTargetColumns}
              loadingTargetColumns={loadingTargetColumns}
              apiUrl={getApiUrl()}
            />
          )}
        </>
      )}

      {flowTab.flow_type === 'integration' && node?.type === 'input' && (
        <>
          {isPostgresSource && (
            <PostgresSourceFields
              formData={formData}
              handleChange={handleChange}
              handleLoadColumns={handleLoadColumns}
              loadingColumns={loadingColumns}
              apiUrl={getApiUrl()}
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
              connectionField={connectionField}
              formData={formData}
              handleChange={handleChange}
              fileFormat={fileFormat}
              apiUrl={getApiUrl()}
              pendingFiles={pendingFiles}
              setPendingFiles={setPendingFiles}
              sheetOptions={sheetOptions}
              setSheetOptions={setSheetOptions}
              fetchFilePreview={fetchFilePreview}
            />
          )}

          {isFileSource && filePreview.open && (
            <div style={{ marginTop: '15px', border: '1px solid var(--border)', padding: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <span>Preview</span>
                <button
                  type="button"
                  onClick={() => setFilePreview(CLOSED_PREVIEW)}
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
              {!filePreview.error && nothingChecked && <div>{t(locale, 'common.columnsNoneSelected')}</div>}
              {!filePreview.error && !nothingChecked && (
                <UniversalTable
                  externalRows={filePreviewRows}
                  externalLoading={filePreview.loading}
                />
              )}
            </div>
          )}
        </>
      )}

      {flowTab.flow_type === 'integration' && node?.type === 'output' && (
        <>
          {isPostgresTarget && (
            <PostgresTargetFields
              connectionField={connectionField}
              formData={formData}
              handleChange={handleChange}
              handleLoadTargetColumns={handleLoadTargetColumns}
              loadingTargetColumns={loadingTargetColumns}
              apiUrl={getApiUrl()}
              showCreateTable={isFileFlow}
              showColumns={false}
              showPostgresOptions={false}
            />
          )}

          {isClickHouseTarget && (
            <ClickHouseTargetFields
              connectionField={connectionField}
              formData={formData}
              handleChange={handleChange}
              apiUrl={getApiUrl()}
              showCreateTable={isFileFlow}
              showColumns={false}
            />
          )}
        </>
      )}

      </div>

      {isSqlSource && (
        <GroupHeader open={sourceSqlVisible} onToggle={() => setSourceSqlVisible((open) => !open)}>
          SQL<span className="obligatory-notice"> - Optional</span>
        </GroupHeader>
      )}

      {isSqlSource && sourceSqlVisible && (
        <div style={{ marginBottom: '20px' }}>
          <SqlEditor
            value={formData.source_sql || ''}
            onChange={(value) => handleChange('source_sql', value)}
            connectionType={connectionType}
            headerActions={(
              <button
                type="button"
                onClick={handlePreviewSourceSql}
                disabled={sqlPreviewLoading}
                className="belt-action"
              >
                <TopbarIcon icon="run" size={16} />
                {sqlPreviewLoading ? t(locale, 'common.sqlExecuting') : t(locale, 'common.sqlTest')}
              </button>
            )}
          />
          <span style={{ color: 'var(--text-muted)', fontFamily: 'monospace' }}>
            {'Optional custom SELECT for source. Use {where_cond_source} for delta condition. For example: SELECT col1, col2, updated_at FROM public.source_table WHERE {where_cond_source}'}
          </span>
          {sqlPreviewPanel}
        </div>
      )}

      {isTargetWithTests && (
        <GroupHeader open={testsVisible} onToggle={() => setTestsVisible((open) => !open)}>
          {t(locale, 'common.targetTests')}<span className="obligatory-notice"> - Optional</span>
        </GroupHeader>
      )}

      {isTargetWithTests && testsVisible && (
        <div style={{ marginBottom: '20px' }}>
          <SqlEditor
            value={formData.tests || ''}
            onChange={(value) => handleChange('tests', value)}
            connectionType={connectionType}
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