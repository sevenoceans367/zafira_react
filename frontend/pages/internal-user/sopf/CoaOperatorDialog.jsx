import React, { useId } from 'react';
import { CardSelect, ConfirmDialog, Field } from '@bainbridge/shared-ui';
import styles from './CoaOperatorDialog.module.css';

const EMPTY_OPTION = { id: '', name: '---Select from list---' };
// ConfirmDialog's overlay is at 40000; the menu must open above it.
const MENU_Z_INDEX = 40010;

export const COA_OPERATOR_REQUIRED_MESSAGE = 'Please select operator before send to ops.';

/**
 * Legacy addcoaestimates.php / updatecoaestimates.php "Operator Assignment" dialog
 * (#compose-modal2): one "Assign an Operator" list and a "Send to Ops" button.
 * COA Ops reuses it for the Post Ops "Postfix PIC" confirm (coa_in_ops_at_glance.php getValidate3).
 */
export default function CoaOperatorDialog({
  open,
  operators = [],
  value = '',
  error = '',
  busy = false,
  onChange,
  onSend,
  onClose,
  title = 'Operator Assignment',
  label = 'Assign an Operator',
  confirmLabel = 'Send to Ops',
  hideCancel = true,
  message,
}) {
  const selectId = useId();
  return (
    <ConfirmDialog
      open={open}
      mode="confirm"
      tone="confirm"
      title={title}
      message={message}
      confirmLabel={confirmLabel}
      hideCancel={hideCancel}
      busy={busy}
      error={error}
      onConfirm={onSend}
      onCancel={onClose}
    >
      <Field id={selectId} label={label}>
        <div className={styles.select}>
          <CardSelect
            id={selectId}
            value={value}
            disabled={busy}
            options={[EMPTY_OPTION, ...operators]}
            placeholder={EMPTY_OPTION.name}
            ariaLabel={label}
            align="start"
            menuZIndex={MENU_Z_INDEX}
            onChange={(next) => onChange?.(next)}
          />
        </div>
      </Field>
    </ConfirmDialog>
  );
}
