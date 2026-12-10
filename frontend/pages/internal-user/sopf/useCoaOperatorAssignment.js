import { useCallback, useRef, useState } from 'react';
import { fetchCoaOperators } from '../../../services/coas.js';
import { COA_OPERATOR_REQUIRED_MESSAGE } from './CoaOperatorDialog.jsx';

/**
 * State for the COA voyage "Assign Operator and Send to Ops" dialog. Legacy getValidate(1)
 * blocks an empty operator, closes the dialog, then runs the normal save with
 * txtBStatus / txtStatus = 1; `onSend(operatorId)` is that save.
 */
export default function useCoaOperatorAssignment(onSend) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [operators, setOperators] = useState([]);
  const loadedRef = useRef(false);
  // A fast double-click on Send to Ops must not start two saves (two voyages on Add).
  const sendingRef = useRef(false);

  const openDialog = useCallback(async () => {
    setError('');
    setOpen(true);
    if (loadedRef.current) return;
    try {
      const list = await fetchCoaOperators();
      setOperators(Array.isArray(list) ? list : []);
      loadedRef.current = true;
    } catch (err) {
      setError(err.message || 'Failed to load operators.');
    }
  }, []);

  const send = useCallback(async () => {
    if (sendingRef.current) return;
    if (!value) {
      setError(COA_OPERATOR_REQUIRED_MESSAGE);
      return;
    }
    setError('');
    setOpen(false);
    sendingRef.current = true;
    try {
      await onSend?.(value);
    } finally {
      sendingRef.current = false;
    }
  }, [value, onSend]);

  return {
    openDialog,
    dialogProps: {
      open,
      operators,
      value,
      error,
      onChange: (next) => {
        setValue(next);
        setError('');
      },
      onSend: send,
      onClose: () => setOpen(false),
    },
  };
}
