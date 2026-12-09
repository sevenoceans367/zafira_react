import React from 'react';
import { attachmentUrl } from '@bainbridge/shared-routing';
import styles from './SavedAttachmentLinks.module.css';

/**
 * Saved finance attachments are stored as two parallel comma lists: stored file names and display names.
 * Returns dropzone-ready items: { file, name, url }.
 */
export function savedAttachments(upload, uploadName) {
  const files = String(upload || '').split(',').map((s) => s.trim()).filter(Boolean);
  const names = String(uploadName || '').split(',').map((s) => s.trim());
  return files.map((file, i) => ({ file, name: names[i] || file, url: attachmentUrl(file) }));
}

/** Saved-records table cell: first file as a link, the rest behind "+N more". */
export default function SavedAttachmentLinks({ upload, uploadName }) {
  const list = savedAttachments(upload, uploadName);
  if (!list.length) return '-';
  const link = (item) => (
    <a key={item.file} className={styles.link} href={item.url} target="_blank" rel="noreferrer" title={item.name}>{item.name}</a>
  );
  const [first, ...rest] = list;
  return (
    <div className={styles.root}>
      {link(first)}
      {rest.length ? (
        <details className={styles.more}>
          <summary>+{rest.length} more</summary>
          {rest.map(link)}
        </details>
      ) : null}
    </div>
  );
}
