// Short facts about a source/target node, shown on its card and on graph nodes.
export function getNodeBadges(node, connections = []) {
  const data = node.data || {};
  const isSource = node.type === 'input';
  const isTarget = node.type === 'output';

  if (!isSource && !isTarget) return { connection: null, mode: null, object: null };

  const connection = connections.find((c) => String(c.id) === String(data.connection_id));

  return {
    connection: data.connection_id ? `${data.connection_id}-${connection?.connection_type || ''}` : null,
    mode: isSource && data.mode ? data.mode : null,
    object: [data.schema_name, isSource ? data.table_name : data.target_table].filter(Boolean).join('.') || null
  };
}
