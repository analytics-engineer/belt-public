import React, { useCallback, useEffect, useState } from 'react';
import { t } from './i18n';
import { TopbarIcon } from './TopbarButton';

const STATUS = {
  applied: { label: 'common.deployCommitApplied', background: '#e6fff3', color: '#0f8f6b' },
  error: { label: 'common.deployPushError', background: '#ffe8e8', color: '#b42318' },
  new: { label: 'common.deployPushNew', background: '#fff4cc', color: '#9a6a00' }
};

const cell = { padding: '10px', verticalAlign: 'top' };
const headCell = { textAlign: 'left', padding: '8px 10px' };
const small = { marginTop: '6px', fontSize: '12px', color: 'var(--muted)' };

export default function GitCommits({ API_URL, locale, canDeploy }) {
  const [commits, setCommits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [applyingSha, setApplyingSha] = useState(null);
  const [error, setError] = useState('');

  const request = useCallback(async (path, options) => {
    const response = await fetch(`${API_URL}/git-commits${path}`, options);
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.detail || `HTTP ${response.status}`);
    }
    return data;
  }, [API_URL]);

  const loadCommits = useCallback(async () => {
    setLoading(true);
    try {
      setCommits((await request('')).items);
    } catch (loadError) {
      setError(`Ошибка получения коммитов: ${loadError.message}`);
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    loadCommits();
  }, [loadCommits]);

  const applyUpTo = async (sha) => {
    setApplyingSha(sha);
    setError('');
    try {
      const result = await request('/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commit_sha: sha })
      });
      if (result.failed) {
        setError(`Остановлено на коммите ${result.failed.slice(0, 8)}: ${result.error}`);
      }
    } catch (applyError) {
      setError(`Ошибка применения: ${applyError.message}`);
    } finally {
      await loadCommits();
      setApplyingSha(null);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
        <h3>{t(locale, 'common.deployCommits')}</h3>
        <button
          className="belt-action"
          onClick={() => { setError(''); loadCommits(); }}
          disabled={loading || applyingSha !== null}
        >
          <TopbarIcon icon="refresh" size={16} />
          {t(locale, 'common.deployCommitRefresh')}
        </button>
      </div>

      {error && (
        <div style={{ marginBottom: '15px', color: 'var(--danger)' }}>{error}</div>
      )}

      {loading && <div>{t(locale, 'common.loading')}</div>}

      {!loading && !error && commits.length === 0 && (
        <div>{t(locale, 'common.deployCommitsEmpty')}</div>
      )}

      {commits.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={headCell}>Commit</th>
              <th style={headCell}>{t(locale, 'common.deployCommitObjects')}</th>
              <th style={{ ...headCell, minWidth: '180px' }}>Status</th>
              <th style={headCell}>{t(locale, 'common.deployAction')}</th>
            </tr>
          </thead>
          <tbody>
            {commits.map((commit) => {
              const status = STATUS[commit.status] || STATUS.new;
              return (
                <tr key={commit.sha} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={cell}>
                    {commit.description}
                    <div style={small}>
                      {commit.sha.slice(0, 8)} · {commit.author} · {new Date(commit.created_at).toLocaleString()}
                    </div>
                  </td>
                  <td style={cell}>
                    <details>
                      <summary>{commit.files.length}</summary>
                      {commit.files.map((file) => (
                        <div key={file} style={small}>{file}</div>
                      ))}
                    </details>
                  </td>
                  <td style={cell}>
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '4px 8px',
                        borderRadius: '999px',
                        background: status.background,
                        color: status.color,
                        fontWeight: 600,
                        fontSize: '12px'
                      }}
                    >
                      {t(locale, status.label)}
                    </span>
                    {commit.applied_at && (
                      <div style={small}>{new Date(commit.applied_at).toLocaleString()}</div>
                    )}
                    {commit.error_message && (
                      <div style={{ ...small, color: 'var(--danger)' }}>{commit.error_message}</div>
                    )}
                  </td>
                  <td style={cell}>
                    {canDeploy && commit.status !== 'applied' ? (
                      <button
                        className="belt-action belt-action-small"
                        onClick={() => applyUpTo(commit.sha)}
                        disabled={loading || applyingSha !== null}
                      >
                        <TopbarIcon icon="check" size={16} />
                        {applyingSha === commit.sha
                          ? `${t(locale, 'common.deployCommitApply')}...`
                          : t(locale, 'common.deployCommitApply')}
                      </button>
                    ) : (
                      <span style={{ color: 'var(--muted)' }}>—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
