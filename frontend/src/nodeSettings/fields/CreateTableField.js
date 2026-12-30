import React from 'react';

// The flow creates the target table on Run when it does not exist yet.
export default function CreateTableField({ formData, handleChange, selectStyle }) {
  return (
    <div style={{ marginBottom: '20px' }}>
      <label style={{ display: 'block', marginBottom: '8px' }}>
        Create table if not exists:<span className="obligatory-notice"> - All columns are text</span>
      </label>
      <select
        value={formData.create_table || 'false'}
        onChange={(e) => handleChange('create_table', e.target.value)}
        style={selectStyle}
      >
        <option value="true">True</option>
        <option value="false">False</option>
      </select>
    </div>
  );
}
