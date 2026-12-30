import axios from 'axios';
import useStore from '../store';
import { t } from '../i18n';
import { notify, openProgress } from '../Components/Feedback';
import { pickedRelativePath } from './fields/FileSourceFields';

// Uploads the files picked in the node to stage/<uuid> and stores stage_id in the node.
// Resolves to true when uploaded, false when cancelled or failed (the picked files are kept).
export async function uploadNodeFiles({ apiUrl, tabId, nodeId }) {
  const { locale, pendingFilesByNode, setPendingFiles, updateNodeInFlow } = useStore.getState();
  const key = `${tabId}/${nodeId}`;
  const files = pendingFilesByNode[key];
  const folder = files[0].webkitRelativePath?.split('/')[0] || files[0].name;

  const controller = new AbortController();
  const progress = openProgress({
    title: t(locale, 'common.filesUploading'),
    message: folder,
    onCancel: () => controller.abort()
  });

  try {
    const fd = new FormData();
    files.forEach((file) => {
      fd.append('files', file);
      fd.append('paths', pickedRelativePath(file));
    });

    const res = await axios.post(`${apiUrl}/stage/upload`, fd, {
      signal: controller.signal,
      onUploadProgress: ({ loaded, total }) => {
        if (total) progress.update(Math.round((loaded / total) * 100));
      }
    });

    updateNodeInFlow(tabId, nodeId, { stage_id: res.data.stage_id, stage_folder: folder });
    setPendingFiles(key, []);
    return true;
  } catch (e) {
    if (!axios.isCancel(e)) notify.error(t(locale, 'common.fileUploadFailed'), e);
    return false;
  } finally {
    progress.close();
  }
}
