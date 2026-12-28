import React from 'react';
import { ClickHouseTableInput } from './DbObjectInput';

const inputStyle = {
  width: '600px',
  padding: '8px',
  boxSizing: 'border-box',
  background: 'var(--input-bg)',
  color: 'var(--text)',
  border: '1px solid var(--border-strong)'
};

const selectStyle = {
  width: '600px',
  padding: '8px',
  background: 'var(--input-bg)',
  color: 'var(--text)',
  border: '1px solid var(--border-strong)'
};

export default function ClickHouseTransformationSourceFields({
  formData,
  handleChange,
  apiUrl
}) {
  return (
    <div style={{ width: '600px' }}>
      <div style={{ marginBottom: '20px', color: 'var(--text-muted)' }}>
        ClickHouse database is taken from connection config: dbname/database.
      </div>

      <div style={{ marginBottom: '20px' }}>
        <label style={{ display: 'block', marginBottom: '8px' }}>Source table name:</label>
        <ClickHouseTableInput
          label="Source table name"
          value={formData.table_name || ''}
          onChange={(value) => handleChange('table_name', value)}
          apiUrl={apiUrl}
          connectionId={formData.connection_id}
          inputStyle={inputStyle}
        />
      </div>

      <div style={{ marginBottom: '20px' }}>
        <label style={{ display: 'block', marginBottom: '8px' }}>Mode:</label>
        <select
          value={formData.mode || ''}
          onChange={(e) => handleChange('mode', e.target.value)}
          style={selectStyle}
        >
          <option value="">Select mode...</option>
          <option value="full">full</option>
          <option value="delta">delta</option>
        </select>
      </div>
    </div>
  );
}