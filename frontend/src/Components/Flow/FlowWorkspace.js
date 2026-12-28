import React from 'react';
import useStore from '../../store';
import { t } from '../../i18n';
import { TopbarIcon } from '../../TopbarButton';
import NodeSettings from '../../NodeSettings';
import { getNodeBadges } from '../../nodeSettings/nodeBadges';

const NODE_ORDER = { input: 0, default: 1, output: 2 };

function NodeCard({ node, connections, selected, onSelect }) {
  const { connection, mode, object } = getNodeBadges(node, connections);

  return (
    <button
      type="button"
      className="belt-node-card"
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span className="belt-node-card-title">{node.data?.label}</span>
      {(connection || mode || object) && (
        <span className="belt-node-card-badges">
          {connection && <span className="belt-node-badge">{connection}</span>}
          {mode && <span className={`belt-node-badge belt-node-badge-${mode}`}>{mode}</span>}
          {object && <span className="belt-node-badge belt-node-badge-object" title={object}>{object}</span>}
        </span>
      )}
    </button>
  );
}

// Integration/transformation flow: the set of nodes is fixed, so they are a row of cards
// and the rest of the space belongs to the settings of the selected node.
export default function FlowWorkspace({ activeTab, connections, onApply, onSave, onRun }) {
  const { locale, setSelectedNode } = useStore();

  const nodes = [...(activeTab.data?.nodes || [])].sort(
    (a, b) => (NODE_ORDER[a.type] ?? 1) - (NODE_ORDER[b.type] ?? 1)
  );
  const selectedNode = nodes.find((n) => n.id === activeTab.selectedNodeId) || nodes[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="belt-flow-header">
        <div className="belt-canvas-toolbar" style={{
          display: 'flex',
          gap: '10px',
          width: 'fit-content',
          background: 'var(--button-area)',
          padding: '8px',
          borderRadius: '5px',
          border: '1px solid var(--border)'
        }}>
          <button type="button" onClick={onApply} className="belt-action">
            <TopbarIcon icon="check" size={16} />
            {t(locale, 'common.apply')}
          </button>
          <button type="button" onClick={onSave} className="belt-action">
            <TopbarIcon icon="save" size={16} />
            {t(locale, 'common.save')}
          </button>
          <div style={{ width: '1px', background: 'var(--border-strong)', margin: '0 5px' }}></div>
          <button type="button" onClick={onRun} className="belt-action belt-action-run">
            <TopbarIcon icon="run" size={16} />
            {t(locale, 'common.run')}
          </button>
        </div>

        <div className="belt-node-cards">
          {nodes.map((node, index) => (
            <React.Fragment key={node.id}>
              {index > 0 && (
                <span className="belt-node-link" aria-hidden="true">
                  <span className="belt-node-link-arrow" />
                </span>
              )}
              <NodeCard
                node={node}
                connections={connections}
                selected={node.id === selectedNode.id}
                onSelect={() => setSelectedNode(activeTab.id, node.id)}
              />
            </React.Fragment>
          ))}
        </div>
      </div>

      <div style={{ flex: '1 1 0', minHeight: 0 }}>
        {selectedNode && (
          <NodeSettings
            key={`${activeTab.id}-${selectedNode.id}`}
            flowTab={activeTab}
            nodeId={selectedNode.id}
            connections={connections}
          />
        )}
      </div>
    </div>
  );
}
