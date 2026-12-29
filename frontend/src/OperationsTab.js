import React, { useEffect, useState } from 'react';
import UniversalTable from './UniversalTable';
import useStore from './store';
import useTableView from './useTableView';
import { t } from './i18n';
import { confirmDialog, notify } from './Components/Feedback';
import { TopbarIcon } from './TopbarButton';

const PAGE_LIMIT = 100;

export default function OperationsTab({ API_URL }) {
  const operationsData = useStore((state) => state.operationsData);
  const setOperationsData = useStore((state) => state.setOperationsData);
  const locale = useStore((state) => state.locale);

  const connections = useStore((state) => state.connectionsList);
  const setConnections = useStore((state) => state.setConnectionsList);
  const objects = useStore((state) => state.objectsList);
  const setObjects = useStore((state) => state.setObjectsList);

  const selectedRequest = useStore((state) => state.operationsSelectedRequest);

  const clearOperationsSelectedRequest = useStore((state) => state.clearOperationsSelectedRequest);
  const detailsRequest = useStore((state) => state.operationsDetailsRequest);
  const setOperationsDetailsRequest = useStore((state) => state.setOperationsDetailsRequest);
  const clearOperationsDetailsRequest = useStore((state) => state.clearOperationsDetailsRequest);

  const requestsView = useTableView(API_URL, 'operations_requests');
  const detailsView = useTableView(API_URL, 'operations_request_details');

  const [selectedConnectionId, setSelectedConnectionId] = useState(
    operationsData?.connectionId ? String(operationsData.connectionId) : ''
  );
  const [selectedObject, setSelectedObject] = useState(
    operationsData?.target || ''
  );

  const [loadingConnections, setLoadingConnections] = useState(false);
  const [loadingObjects, setLoadingObjects] = useState(false);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [errorText, setErrorText] = useState('');

  useEffect(() => {
    loadConnections();
  }, []);

  useEffect(() => {
    if (operationsData) {
      setSelectedConnectionId(operationsData.connectionId ? String(operationsData.connectionId) : '');
      setSelectedObject(operationsData.target || '');
    }
  }, [operationsData]);

  const loadConnections = async () => {
    if (connections.length > 0) return;

    setLoadingConnections(true);
    setErrorText('');

    try {
      const res = await fetch(`${API_URL}/operations/connections`);
      if (!res.ok) throw new Error(`Ошибка: ${res.status}`);

      const data = await res.json();
      setConnections(Array.isArray(data) ? data : []);
    } catch (e) {
      setErrorText(String(e.message || e));
    } finally {
      setLoadingConnections(false);
    }
  };

  const loadObjects = async () => {
    if (!selectedConnectionId || objects.length > 0) return;

    setLoadingObjects(true);
    setErrorText('');

    try {
      const res = await fetch(
        `${API_URL}/operations/objects?connection_id=${encodeURIComponent(selectedConnectionId)}`
      );

      if (!res.ok) throw new Error(`Ошибка: ${res.status}`);

      const data = await res.json();
      setObjects(Array.isArray(data) ? data : []);
    } catch (e) {
      setErrorText(String(e.message || e));
    } finally {
      setLoadingObjects(false);
    }
  };

  const handleConnectionChange = (value) => {
    setSelectedConnectionId(value);
    setSelectedObject('');
    setObjects([]);
    setErrorText('');
  };

  const buildRequestsUrl = ({ limit, offset, filterModel, withCount = false }) => {
    const url = new URL(`${API_URL}/operations/requests`, window.location.origin);

    url.searchParams.set('connection_id', selectedConnectionId);
    url.searchParams.set('target', selectedObject);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('offset', String(offset));
    url.searchParams.set('_ts', String(Date.now()));

    if (filterModel && Object.keys(filterModel).length > 0) {
      url.searchParams.set('filters', JSON.stringify(filterModel));
    }

    if (withCount) {
      url.searchParams.set('with_count', '1');
    }

    return url.toString();
  };

  const loadRequests = async ({
    limit = PAGE_LIMIT,
    offset = 0,
    withCount = false,
    filterModel = {}
  } = {}) => {
    if (!selectedConnectionId || !selectedObject) return;

    const safeLimit = limit || PAGE_LIMIT;
    const safeOffset = Math.max(0, offset || 0);

    try {
      setLoadingRequests(true);
      setErrorText('');

      const res = await fetch(
        buildRequestsUrl({
          limit: safeLimit,
          offset: safeOffset,
          filterModel,
          withCount
        })
      );

      if (!res.ok) throw new Error(`Ошибка: ${res.status}`);

      const data = await res.json();

      const rows = Array.isArray(data)
        ? data
        : (Array.isArray(data.rows) ? data.rows : []);

      const responseTotal = Array.isArray(data) ? null : data.total;

      const sameFilter =
        JSON.stringify(operationsData?.filterModel || {}) === JSON.stringify(filterModel || {});

      const nextTotal =
        responseTotal !== null && responseTotal !== undefined
          ? responseTotal
          : (sameFilter ? operationsData?.total ?? null : null);

      clearOperationsSelectedRequest();
      clearOperationsDetailsRequest();

      setOperationsData({
        connectionId: selectedConnectionId,
        target: selectedObject,
        rows,
        total: nextTotal,
        limit: safeLimit,
        offset: safeOffset,
        filterModel,
        loadedAt: new Date().toISOString()
      });
    } catch (e) {
      setErrorText(String(e.message || e));
    } finally {
      setLoadingRequests(false);
    }
  };

  const handleRequestsPageChange = ({ limit, offset, filterModel, withCount }) => {
    loadRequests({
      limit: limit || PAGE_LIMIT,
      offset: offset || 0,
      filterModel: filterModel || {},
      withCount: Boolean(withCount)
    });
  };

  const handleDeleteClick = async () => {
    if (!operationsData?.connectionId || !operationsData?.target) return;

    const isSingleRequest = Boolean(selectedRequest);

    const confirmed = await confirmDialog({
      title: t(locale, isSingleRequest ? 'common.deleteRequest' : 'common.deleteAllData'),
      message: [
        operationsData.target,
        isSingleRequest && `Request ID: ${selectedRequest.request_id}`,
        `\n${t(locale, 'common.objectDeleteHint')}`
      ].filter(Boolean).join('\n'),
      confirmText: t(locale, 'common.delete'),
      danger: true
    });
    if (!confirmed) return;

    try {
      setErrorText('');

      const url = isSingleRequest
        ? `${API_URL}/operations/delete-requests`
        : `${API_URL}/operations/delete-all`;

      const body = isSingleRequest
        ? {
          connection_id: operationsData.connectionId,
          target: operationsData.target,
          request_ids: [String(selectedRequest.request_id)]
        }
        : {
          connection_id: operationsData.connectionId,
          target: operationsData.target
        };

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const detail = errorData.detail;

        if (typeof detail === 'object' && detail !== null) {
          throw new Error(detail.message || JSON.stringify(detail));
        }

        throw new Error(detail || `Ошибка удаления: ${res.status}`);
      }

      notify.success(t(locale, isSingleRequest ? 'common.requestDeleted' : 'common.allDataDeleted'));
      clearOperationsSelectedRequest();
      clearOperationsDetailsRequest();

      await loadRequests({
        limit: operationsData.limit || PAGE_LIMIT,
        offset: isSingleRequest ? (operationsData.offset || 0) : 0,
        filterModel: operationsData.filterModel || {}
      });
    } catch (e) {
      console.error(e);
      setErrorText(String(e.message || e));
    }
  };

  return (
    <div style={{ height: '100%', padding: '15px', boxSizing: 'border-box', background: 'var(--app-bg)', color: 'var(--text)', overflow: 'auto' }}>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', marginBottom: '20px', flexWrap: 'wrap' }}>
        <div className="belt-panel">
          <label>
            Connection
            <select
              value={selectedConnectionId}
              onFocus={loadConnections}
              onChange={(e) => handleConnectionChange(e.target.value)}
            >
              <option value="">{loadingConnections ? 'Loading...' : 'Select connection'}</option>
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
              value={selectedObject}
              onFocus={loadObjects}
              onChange={(e) => setSelectedObject(e.target.value)}
              disabled={!selectedConnectionId}
            >
              <option value="">{loadingObjects ? 'Loading...' : 'Select object'}</option>
              {objects.map((obj) => (
                <option key={obj.target} value={obj.target}>
                  {obj.target}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="belt-panel">
          <button
            onClick={() => loadRequests({ limit: PAGE_LIMIT, offset: 0, filterModel: {} })}
            disabled={!selectedConnectionId || !selectedObject || loadingRequests}
            className="belt-action belt-action-primary"
          >
            <TopbarIcon icon="refresh" size={16} />
            {loadingRequests ? 'Loading...' : t(locale, 'common.loadrequests')}
          </button>

          <button
            onClick={() => {
              if (!selectedRequest) return;
              setOperationsDetailsRequest(selectedRequest);
            }}
            disabled={!selectedRequest}
            className="belt-action"
          >
            <TopbarIcon icon="details" size={16} />
            {t(locale, 'common.loaddetails')}
          </button>
        </div>

        <div className="belt-panel" style={{ marginLeft: 'auto' }}>
          <button
            onClick={handleDeleteClick}
            disabled={!selectedConnectionId || !selectedObject}
            className="belt-action belt-action-danger"
          >
            <TopbarIcon icon="trash" size={16} />
            {t(locale, selectedRequest ? 'common.deleteRequest' : 'common.deleteAllData')}
          </button>
        </div>
      </div>

      {errorText && (
        <div style={{ marginBottom: '15px', padding: '10px', border: '1px solid var(--border)', background: 'var(--workspace-bg)', color: 'var(--danger)', borderRadius: '4px' }}>
          {errorText}
        </div>
      )}

      {operationsData?.rows ? (
        <UniversalTable
          externalRows={operationsData.rows}
          syncOperationsSelection={true}
          totalRows={operationsData.total}
          pageLimit={operationsData.limit || PAGE_LIMIT}
          pageOffset={operationsData.offset || 0}
          onPageChange={handleRequestsPageChange}
          columnViewKey={requestsView.key}
          columnViewExternal={requestsView.view}
          onColumnViewChange={requestsView.onChange}
          columnViewSaveFailed={requestsView.saveFailed}
          alwaysShowColumnMenu={true}
        />
      ) : (
        <div>Select connection and object, then press Load requests</div>
      )}

      {detailsRequest?.request_id && (
        <div style={{
          marginTop: '10px',
          marginBottom: '30px',
          borderTop: '2px solid var(--border)',
          background: 'var(--workspace-bg)'
        }}>
          <div style={{
            padding: '4px 0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            color: 'var(--text)'
          }}>
            <span style={{ fontSize: '12px' }}>
              Request: {detailsRequest.request_id}
            </span>

            <button
              onClick={clearOperationsDetailsRequest}
              style={{
                cursor: 'pointer',
                background: '#fff',
                border: '1px',
                color: 'var(--danger)'
              }}
            >
              ✕
            </button>
          </div>

          <UniversalTable
            key={detailsRequest.request_id}
            endpointUrl={`${API_URL}/operations/request_detailed?connection_id=${encodeURIComponent(operationsData.connectionId)}&target=${encodeURIComponent(operationsData.target)}&request_id=${encodeURIComponent(detailsRequest.request_id)}`}
            columnViewKey={detailsView.key}
            columnViewExternal={detailsView.view}
            onColumnViewChange={detailsView.onChange}
            columnViewSaveFailed={detailsView.saveFailed}
            alwaysShowColumnMenu={true}
          />
        </div>
      )}
    </div>
  );
}