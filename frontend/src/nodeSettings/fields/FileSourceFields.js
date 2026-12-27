import React, { useEffect, useState } from 'react';
import useStore from '../../store';
import { t } from '../../i18n';
import { notify } from '../../Components/Feedback';

const inputStyle = {
  width: '100%',
  padding: '8px',
  boxSizing: 'border-box',
  background: 'var(--input-bg)',
  color: 'var(--text)',
  border: '1px solid var(--border-strong)'
};

const selectStyle = {
  width: '100%',
  padding: '8px',
  marginBottom: '8px',
  background: 'var(--input-bg)',
  color: 'var(--text)',
  border: '1px solid var(--border-strong)'
};

export const FILE_EXTENSIONS = {
  csv: ['.csv'],
  excel: ['.xlsx', '.xlsm']
};

export const matchesFileType = (name, fileFormat) =>
  (FILE_EXTENSIONS[fileFormat] || []).some((ext) => name.toLowerCase().endsWith(ext));

// Path of a picked file inside the picked folder; a single picked file is just its name.
export const pickedRelativePath = (file) =>
  file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(1).join('/') : file.name;

export default function FileSourceFields({
  formData,
  handleChange,
  fileFormat,
  apiUrl,
  pendingFiles,
  setPendingFiles,
  sheetOptions,
  setSheetOptions,
  handleLoadColumns,
  loadingColumns
}) {
  const isExcel = fileFormat === 'excel';
  const stageId = formData.stage_id;
  const [stageFileCount, setStageFileCount] = useState(null);

  useEffect(() => {
    if (!stageId) {
      setStageFileCount(null);
      return;
    }

    fetch(`${apiUrl}/stage/${stageId}/files`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setStageFileCount(
        (Array.isArray(data) ? data : []).filter((p) => matchesFileType(p, fileFormat)).length
      ))
      .catch(() => setStageFileCount(null));
  }, [apiUrl, stageId, fileFormat]);

  // Excel: sheet list is available right after a folder is picked (or from stage on reopen).
  useEffect(() => {
    if (!isExcel) return;

    let request;
    if (pendingFiles.length) {
      const fd = new FormData();
      fd.append('file', pendingFiles[0]);
      fd.append('name', pickedRelativePath(pendingFiles[0]));
      request = fetch(`${apiUrl}/stage/sheets`, { method: 'POST', body: fd });
    } else if (stageId) {
      request = fetch(`${apiUrl}/stage/${stageId}/sheets`);
    } else {
      setSheetOptions([]);
      return;
    }

    request
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setSheetOptions(Array.isArray(data) ? data : []))
      .catch(() => setSheetOptions([]));
  }, [apiUrl, isExcel, pendingFiles, stageId, setSheetOptions]);

  const handlePick = (fileList) => {
    const list = Array.from(fileList || []).filter((f) => matchesFileType(f.name, fileFormat));

    if (!list.length) {
      const { locale } = useStore.getState();
      notify.warning(`${t(locale, 'common.fileWrongType')} ${FILE_EXTENSIONS[fileFormat].join(', ')}`);
      return;
    }

    setPendingFiles(list);
  };

  const pendingName = pendingFiles.length ? pendingFiles[0].webkitRelativePath.split('/')[0] : '';
  const shownName = pendingName || formData.stage_folder || '';
  const fileCount = pendingFiles.length || stageFileCount;

  const allSheets = [...new Set([...sheetOptions, ...(formData.sheet ? [formData.sheet] : [])])];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '600px', alignItems: 'start' }}>
      <div>
        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', marginBottom: '8px' }}>File type:</label>
          <select
            value={fileFormat}
            onChange={(e) => {
              handleChange('file_format', e.target.value);
              setPendingFiles([]);
            }}
            style={selectStyle}
          >
            <option value="csv">CSV</option>
            <option value="excel">Excel</option>
          </select>
        </div>

        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', marginBottom: '8px' }}>
            Folder:{shownName && fileCount != null && (
              <span className="obligatory-notice"> {fileCount} files</span>
            )}
          </label>
          <label style={{ ...selectStyle, display: 'block', boxSizing: 'border-box', minHeight: '36px', cursor: 'pointer' }}>
            {shownName || 'Select folder...'}
            <input
              type="file"
              webkitdirectory=""
              directory=""
              multiple
              onChange={(e) => { handlePick(e.target.files); e.target.value = ''; }}
              style={{ display: 'none' }}
            />
          </label>
        </div>

        {isExcel ? (
          <>
            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', marginBottom: '8px' }}>Sheet:</label>
              <select
                value={formData.sheet || ''}
                onChange={(e) => handleChange('sheet', e.target.value)}
                style={selectStyle}
              >
                <option value="">First sheet</option>
                {allSheets.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', marginBottom: '8px' }}>Range:</label>
              <input
                type="text"
                value={formData.range || ''}
                onChange={(e) => handleChange('range', e.target.value)}
                placeholder="A5:F"
                style={inputStyle}
              />
            </div>
          </>
        ) : (
          <div style={{ display: 'flex', gap: '20px', marginBottom: '20px' }}>
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', marginBottom: '8px' }}>Delimiter:</label>
              <select
                value={formData.delimiter || ','}
                onChange={(e) => handleChange('delimiter', e.target.value)}
                style={selectStyle}
              >
                <option value=",">, (comma)</option>
                <option value=";">; (semicolon)</option>
                <option value="\t">tab</option>
                <option value="|">| (pipe)</option>
              </select>
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', marginBottom: '8px' }}>Encoding:</label>
              <select
                value={formData.encoding || 'utf-8-sig'}
                onChange={(e) => handleChange('encoding', e.target.value)}
                style={selectStyle}
              >
                <option value="utf-8-sig">UTF-8</option>
                <option value="cp1251">Windows-1251</option>
              </select>
            </div>
          </div>
        )}

        <div style={{ marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label style={{ marginBottom: '8px' }}>Result columns:</label>
            <button
              type="button"
              onClick={handleLoadColumns}
              title="Load columns"
              className="load-columns-button"
              style={{
                width: '24px',
                height: '24px',
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'transparent',
                color: 'var(--button-update)',
                border: '1px solid var(--border-soft)',
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '20px',
                lineHeight: 1
              }}
            >
              <span className={loadingColumns ? 'spin-icon' : ''}>⟳</span>
            </button>
          </div>
          <input
            type="text"
            value={formData.columns || ''}
            onChange={(e) => handleChange('columns', e.target.value)}
            placeholder="id, name, date"
            style={inputStyle}
          />
        </div>
      </div>

    </div>
  );
}
