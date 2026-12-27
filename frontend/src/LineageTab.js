import React, { useState } from 'react';
import axios from 'axios';
import LineageViewer from './LineageViewer';
import useStore from './store';
import { t } from './i18n';
import { notify } from './Components/Feedback';
import { TopbarIcon } from './TopbarButton';

export default function LineageTab({ API_URL, connections = [] }) {
  const locale = useStore((state) => state.locale);
  const lineageData = useStore((state) => state.lineageData);
  const setLineageData = useStore((state) => state.setLineageData);

  const connectionId = lineageData.connectionId || '';
  const objectName = lineageData.objectName || '';
  const canBuildLineage = Boolean(connectionId && objectName);
  const flowBlocks = lineageData.flowBlocks || [];

  const [lineageMode, setLineageMode] = useState('objects');
  const [objects, setObjects] = useState([]);
  const [loadingObjects, setLoadingObjects] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');

  const handleBuildLineage = async (mode) => {
    setLineageMode(mode);

    if (!connectionId || !objectName) {
      notify.warning(t(locale, 'common.lineageEmpty'));
      return;
    }

    setLoading(true);
    setErrorText('');

    try {
      const res = await axios.get(`${API_URL}/lineage/table`, {
        params: {
          connection_id: connectionId,
          object_name: objectName,
        },
      });

      setLineageData({
        connectionId,
        objectName,
        flowBlocks: res.data || []
      });
    } catch (err) {
      console.error(err);
      setErrorText(
        err.response?.data?.detail || err.message || 'Lineage loading error'
      );
      /*setLineageData({ flowBlocks: [] });*/
    } finally {
      setLoading(false);
    }
  };

  const loadObjects = async () => {
    if (!connectionId) return;

    setLoadingObjects(true);
    setErrorText('');

    try {
      const res = await axios.get(`${API_URL}/lineage/objects`, {
        params: { connection_id: connectionId }
      });
      setObjects(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setErrorText(err.response?.data?.detail || err.message);
    } finally {
      setLoadingObjects(false);
    }
  };

  const lineageButtons = [
    { mode: 'objects', icon: 'pack', label: loading && lineageMode === 'objects' ? 'Loading...' : 'Object Lineage' },
    { mode: 'flows', icon: 'flow', label: loading && lineageMode === 'flows' ? 'Loading...' : 'Flow Lineage' },
    { mode: 'detailed', icon: 'details', label: loading && lineageMode === 'detailed' ? 'Loading...' : 'Detailed Lineage' },
  ];

  return (
    <div style={{ position: 'relative', height: '100%', overflow: 'hidden', background: 'var(--app-bg)', color: 'var(--text)' }}>
      <LineageViewer
        flowBlocks={flowBlocks}
        connections={connections}
        mode={lineageMode}
      />

      <div style={{
        position: 'absolute',
        top: 15,
        left: 15,
        right: 15,
        zIndex: 5,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'flex-start',
        gap: '8px',
        pointerEvents: 'none'
      }}>
        <div className="belt-panel">
          <label>
            Connection
            <select
              value={connectionId}
              onChange={(e) => {
                setLineageData({
                  connectionId: e.target.value,
                  objectName: ''
                });
                setObjects([]);
              }}
            >
              <option value="">Select connection</option>
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id} {c.name ? `/ ${c.name}` : ''}
                </option>
              ))}
            </select>
          </label>

          <label>
            Object
            <select
              value={objectName}
              onFocus={loadObjects}
              onChange={(e) => setLineageData({ objectName: e.target.value })}
              disabled={!connectionId}
            >
              <option value="">{loadingObjects ? 'Loading...' : 'Select object'}</option>
              {objects.map((obj) => (
                <option key={obj.object_name} value={obj.object_name}>
                  {obj.object_name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="belt-panel">
          {lineageButtons.map((button) => (
            <button
              key={button.mode}
              type="button"
              onClick={() => handleBuildLineage(button.mode)}
              disabled={!canBuildLineage || loading}
              className={`belt-action${button.mode === lineageMode ? ' belt-action-primary' : ''}`}
            >
              <TopbarIcon icon={button.icon} size={16} />
              {button.label}
            </button>
          ))}

          {flowBlocks.length > 0 && (
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Flows count: {flowBlocks.length}
            </span>
          )}
        </div>

        {errorText && (
          <div style={{ flexBasis: '100%', display: 'flex' }}>
            <div className="belt-panel" style={{ color: '#ff7777' }}>
              {errorText}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
