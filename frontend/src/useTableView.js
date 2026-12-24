import { useCallback, useEffect } from 'react';
import axios from 'axios';
import useStore from './store';

const SAVE_DELAY_MS = 1000;

let loadPromise = null;
let saveQueue = Promise.resolve();
const saveTimers = {};

const loadTableViews = (apiUrl) => {
  if (!loadPromise) {
    loadPromise = axios.get(`${apiUrl}/api/table-views`)
      .then((res) => useStore.getState().mergeLoadedTableViews(res.data || {}))
      .catch((e) => {
        console.error('Error loading table views', e);
        loadPromise = null; // retry when a monitoring table is opened next time
      });
  }
};

const scheduleSave = (apiUrl, key) => {
  clearTimeout(saveTimers[key]);

  saveTimers[key] = setTimeout(() => {
    // One request at a time, so an older view can't overwrite a newer one.
    saveQueue = saveQueue.then(async () => {
      const { tableViews, setTableViewSaveFailed } = useStore.getState();
      const url = `${apiUrl}/api/table-views/${key}`;

      try {
        if (tableViews[key]) {
          await axios.put(url, tableViews[key]);
        } else {
          await axios.delete(url);
        }
        setTableViewSaveFailed(false);
      } catch (e) {
        console.error('Error saving table view', e);
        setTableViewSaveFailed(true);
      }
    });
  }, SAVE_DELAY_MS);
};

// The user's saved column view for one table type. A null key turns saving off.
export default function useTableView(apiUrl, key) {
  const view = useStore((state) => (key ? state.tableViews[key] : null));
  const saveFailed = useStore((state) => state.tableViewSaveFailed);

  useEffect(() => {
    if (key) loadTableViews(apiUrl);
  }, [apiUrl, key]);

  const onChange = useCallback((nextView) => {
    useStore.getState().setTableView(key, nextView);
    scheduleSave(apiUrl, key);
  }, [apiUrl, key]);

  return key ? { key, view, onChange, saveFailed } : {};
}
