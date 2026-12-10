import React, { useId } from 'react';
import { ConfirmDialog, Field, Select } from '@bainbridge/shared-ui';

export const COA_OPERATOR_REQUIRED_MESSAGE = 'Please select operator before send to ops.';

/**
 * Legacy addcoaestimates.php / updatecoaestimates.php "Operator Assignment" dialog
 * (#compose-modal2): one "Assign an Operator" list and a "Send to Ops" button.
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
}) {
  const selectId = useId();
  return (
    <ConfirmDialog
      open={open}
      mode="confirm"
      tone="confirm"
      title="Operator Assignment"
      confirmLabel="Send to Ops"
      hideCancel
      busy={busy}
      error={error}
      onConfirm={onSend}
      onCancel={onClose}
    >
      <Field id={selectId} label="Assign an Operator">
        <Select
          id={selectId}
          value={value}
          disabled={busy}
          onChange={(event) => onChange?.(event.target.value)}
        >
          <option value="">---Select from list---</option>
          {operators.map((option) => (
            <option key={option.id} value={option.id}>{option.name}</option>
          ))}
        </Select>
      </Field>
    </ConfirmDialog>
  );
}
