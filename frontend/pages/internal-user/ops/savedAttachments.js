import { attachmentUrl } from '@bainbridge/shared-routing';

/**
 * Saved finance attachments are stored as two parallel comma lists: stored file names and display names.
 * Returns dropzone-ready items: { file, name, url }.
 */
export function savedAttachments(upload, uploadName) {
  // Pair file and name by position first, then drop blank entries, so a blank slot cannot shift the names.
  const names = String(uploadName || '').split(',');
  return String(upload || '').split(',')
    .map((file, i) => ({ file: file.trim(), name: (names[i] || '').trim() }))
    .filter((item) => item.file)
    .map((item) => ({ ...item, name: item.name || item.file, url: attachmentUrl(item.file) }));
}
