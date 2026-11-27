// References to encrypted local vault entries, never the credentials themselves.
const identityKeys = ['prism.openrouter.owner', 'prism.run-center.owner'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function transferReferences(value) {
  const result = {};
  for (const key of identityKeys) if (typeof value?.[key] === 'string' && uuid.test(value[key])) result[key] = value[key];
  if (['grid', 'list'].includes(value?.['gembot.drive.view'])) result['gembot.drive.view'] = value['gembot.drive.view'];
  return result;
}
export function workspaceBackup(workspace, storage) {
  const values = Object.fromEntries([...identityKeys, 'gembot.drive.view'].map(key => [key, storage.getItem(key)]));
  return {...workspace, desktopTransfer: {version: 1, references: transferReferences(values)}};
}
export function backupReferences(backup) {
  return backup?.desktopTransfer?.version === 1 ? transferReferences(backup.desktopTransfer.references) : {};
}
export async function restoreWorkspaceReferences(references, storage, persist) {
  const entries = Object.entries(transferReferences(references));
  const previous = entries.map(([key]) => [key, storage.getItem(key)]);
  try {
    for (const [key, value] of entries) storage.setItem(key, value);
    await persist();
  } catch (error) {
    for (const [key, value] of previous) {
      if (value === null) storage.removeItem(key); else storage.setItem(key, value);
    }
    throw error;
  }
}
