import React from 'react';
import useStore from '../../store';
import { t } from '../../i18n';
import { notify } from '../Feedback';
import { loadLatestChainRun } from '../Monitoring/ChainRunsArchive';
import { TopbarIcon } from '../../TopbarButton';

export default function ProcessChainToolbar({
    activeTab,
    activeChainId,
    apiUrl,
    isChainMonitoring,
    addNode,
    handleApplyToStore,
    saveFlow,
    runFlow,
    onOpenNotifications
}) {
    const { setChainMonitorState, requestChainRunsRefresh, locale } = useStore();

    const openMonitoring = async () => {
        const tabId = activeTab.id;
        setChainMonitorState(tabId, { mode: 'monitoring' });
        if (!activeChainId) return;

        try {
            const latest = await loadLatestChainRun(apiUrl, activeChainId);
            if (!latest) return;

            // Состояние берём после загрузки: дерево могли раскрыть, пока шёл запрос.
            const current = useStore.getState().chainMonitorByTab[tabId];
            setChainMonitorState(tabId, {
                expanded: {
                    ...current?.expanded,
                    ...Object.fromEntries(latest.expandedKeys.map((key) => [key, true]))
                },
                runsByDay: { ...current?.runsByDay, [latest.dateKey]: latest.runs },
                selectedRunId: latest.runId,
                selectedDateKey: latest.dateKey,
                selectedRunDetails: latest.details
            });
        } catch (err) {
            notify.error(t(locale, 'common.chainRunsLoadFailed'), err);
        }
    };

    return (
        <div className="belt-canvas-toolbar" style={{
            position: 'absolute',
            top: 15,
            left: 15,
            zIndex: 5,
            display: 'flex',
            gap: '10px',
            background: 'var(--button-area)',
            padding: '8px',
            borderRadius: '5px',
            border: '1px solid var(--border)'
        }}>
            {isChainMonitoring ? (
                <>
                    <button
                        onClick={() => setChainMonitorState(activeTab.id, { mode: 'modeling' })}
                        className="belt-action"
                    >
                        <TopbarIcon icon="back" size={16} />
                        {t(locale, 'common.modeling')}
                    </button>

                    <button
                        onClick={() => requestChainRunsRefresh(activeTab.id)}
                        className="belt-action"
                    >
                        <TopbarIcon icon="refresh" size={16} />
                        {t(locale, 'common.refreshDay')}
                    </button>

                    <span style={{ fontSize: '12px', color: 'var(--text-muted)', alignSelf: 'center' }}>
                        Monitoring mode
                    </span>
                </>
            ) : (
                <>
                    <button className="belt-action" onClick={() => addNode('FlowStep')}>
                        <TopbarIcon icon="plus" size={16} />
                        Add Node
                    </button>

                    <div style={{ width: '1px', background: 'var(--border-strong)', margin: '0 5px' }}></div>

                    <button
                        onClick={handleApplyToStore}
                        className="belt-action"
                    >
                        <TopbarIcon icon="check" size={16} />
                        {t(locale, 'common.apply')}
                    </button>

                    <button onClick={saveFlow} className="belt-action">
                        <TopbarIcon icon="save" size={16} />
                        {t(locale, 'common.save')}
                    </button>

                    <div style={{ width: '1px', background: 'var(--border-strong)', margin: '0 5px' }}></div>

                    <button
                        onClick={runFlow}
                        className="belt-action belt-action-run"
                    >
                        <TopbarIcon icon="run" size={16} />
                        {t(locale, 'common.run')}
                    </button>

                    <div style={{ width: '1px', background: 'var(--border-strong)', margin: '0 5px' }}></div>
                    <button
                        onClick={openMonitoring}
                        className="belt-action"
                    >
                        <TopbarIcon icon="monitor" size={16} />
                        {t(locale, 'common.monitoring')}
                    </button>

                    <button
                        type="button"
                        onClick={onOpenNotifications}
                        className="belt-action"
                    >
                        <TopbarIcon icon="bell" size={16} />
                        Notifications
                    </button>
                </>
            )}
        </div>
    );
}