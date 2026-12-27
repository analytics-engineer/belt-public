import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { python } from '@codemirror/lang-python';
import { syntaxHighlighting } from '@codemirror/language';
import { keymap } from '@codemirror/view';
import { editorTheme, sqlHighlightStyle } from './SqlEditor';
import { TopbarIcon } from '../../TopbarButton';
import useStore from '../../store';
import { t } from '../../i18n';
import { confirmDialog } from '../../Components/Feedback';

export default function PythonScriptEditor({
  scriptPath,
  apiUrl,
  height = '500px',
  endpoint = 'python-file-content'
}) {
  const locale = useStore((state) => state.locale);
  const [content, setContent] = useState('');
  const [savedContent, setSavedContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const isDirty = content !== savedContent;

  const loadFile = useCallback(async () => {
    if (!scriptPath) return;

    setLoading(true);
    setError('');

    try {
      const response = await fetch(
        `${apiUrl}/workspace/${endpoint}?path=${encodeURIComponent(scriptPath)}`
      );
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.detail || `HTTP ${response.status}`);
      }

      setContent(data.content);
      setSavedContent(data.content);
    } catch (e) {
      setContent('');
      setSavedContent('');
      setError(`Load error: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }, [apiUrl, endpoint, scriptPath]);

  useEffect(() => {
    loadFile();
  }, [loadFile]);

  const saveFile = useCallback(async () => {
    if (!scriptPath || saving) return;

    setSaving(true);
    setError('');

    try {
      const response = await fetch(`${apiUrl}/workspace/${endpoint}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: scriptPath, content })
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.detail || `HTTP ${response.status}`);
      }

      setSavedContent(content);
    } catch (e) {
      setError(`Save error: ${e.message}`);
    } finally {
      setSaving(false);
    }
  }, [apiUrl, endpoint, scriptPath, content, saving]);

  const handleReload = async () => {
    if (isDirty) {
      const confirmed = await confirmDialog({
        title: t(locale, 'common.discardTitle'),
        message: `${scriptPath}\n\n${t(locale, 'common.discardHint')}`,
        confirmText: t(locale, 'common.discard'),
        danger: true
      });
      if (!confirmed) return;
    }
    loadFile();
  };

  // Ctrl+S / Cmd+S inside the editor saves the file.
  const saveRef = useRef(saveFile);
  saveRef.current = saveFile;

  const extensions = useMemo(() => [
    python(),
    editorTheme,
    syntaxHighlighting(sqlHighlightStyle),
    keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { saveRef.current(); return true; } }])
  ], []);

  if (!scriptPath) return null;

  const containerStyle = isFullscreen
    ? {
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 1000,
      background: 'var(--app-bg)',
      padding: '15px',
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column'
    }
    : { display: 'flex', flexDirection: 'column', marginTop: '20px', maxWidth: '1240px' };

  const editorWrapperStyle = isFullscreen
    ? { flex: '1 1 auto', minHeight: 0 }
    : { height, minHeight: '150px', resize: 'vertical', overflow: 'hidden' };

  return (
    <div style={containerStyle}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
        <label style={{ margin: 0 }}>
          {scriptPath}{isDirty ? ' *' : ''}
        </label>

        <button
          type="button"
          onClick={saveFile}
          disabled={!isDirty || saving || loading}
          className="belt-action belt-action-primary"
        >
          <TopbarIcon icon="save" size={16} />
          {saving ? 'Saving...' : 'Save'}
        </button>

        <button
          type="button"
          onClick={handleReload}
          disabled={loading || saving}
          className="belt-action"
        >
          <TopbarIcon icon="refresh" size={16} />
          Reload
        </button>

        {error && <span style={{ color: 'var(--danger-text, red)' }}>{error}</span>}

        <button
          type="button"
          className="belt-icon-button"
          title={isFullscreen ? 'Свернуть' : 'На весь экран'}
          onClick={() => setIsFullscreen((prev) => !prev)}
          style={{ fontSize: '16px', color: 'var(--text-muted)', marginLeft: 'auto' }}
        >
          {isFullscreen ? '⤡' : '⤢'}
        </button>
      </div>

      <div style={editorWrapperStyle}>
        <CodeMirror
          value={content}
          height="100%"
          width="100%"
          style={{ height: '100%' }}
          extensions={extensions}
          editable={!loading}
          onChange={setContent}
        />
      </div>
    </div>
  );
}
