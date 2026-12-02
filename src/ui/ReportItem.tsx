import { useId, useState } from 'react';
import type { ContentItem } from '../content/schemas.ts';
import { REPORT_REASONS, saveReport, type ReportReason } from '../storage/db.ts';
import styles from './ui.module.css';

/** "Report this item": a reason and a note, saved on the device and included in the export. */
export function ReportItem({ item }: { item: ContentItem }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>(REPORT_REASONS[0]);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const id = useId();

  if (!open) {
    return (
      <>
        <button type="button" className={styles.secondary} onClick={() => setOpen(true)}>
          Report this item
        </button>
        {sent && (
          <span role="status" className={styles.muted}>
            Report saved.
          </span>
        )}
      </>
    );
  }
  return (
    <form
      aria-label={`Report ${item.id}`}
      className={styles.report}
      onSubmit={(event) => {
        event.preventDefault();
        void saveReport({ itemId: item.id, type: item.type, reason, note: note.trim(), at: new Date().toISOString() }).then(() => {
          setOpen(false);
          setSent(true);
          setNote('');
        });
      }}
    >
      <label htmlFor={`${id}-reason`}>What is wrong with {item.id}?</label>
      <select id={`${id}-reason`} value={reason} onChange={(event) => setReason(event.target.value as ReportReason)}>
        {REPORT_REASONS.map((r) => (
          <option key={r}>{r}</option>
        ))}
      </select>
      <label htmlFor={`${id}-note`}>Note (optional)</label>
      <textarea id={`${id}-note`} rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
      <div>
        <button type="submit" className={styles.primary}>
          Save report
        </button>
        <button type="button" className={styles.secondary} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
