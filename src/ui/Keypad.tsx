import { useEffect, useRef, useState } from 'preact/hooks';
import { MAX_QTY } from '../lib/money';
import { Dialog, Button } from './parts';
import { Icon } from './Icon';

export interface KeypadProps {
  title: string;
  /** What the number means, shown above the display. */
  hint: string;
  initial?: number;
  confirmLabel: string;
  allowZero?: boolean;
  onConfirm: (value: number) => void;
  onClose: () => void;
}

/** Large-key number entry. Physical keyboards work too: digits, Backspace, Enter. */
export function Keypad({
  title,
  hint,
  initial,
  confirmLabel,
  allowZero = true,
  onConfirm,
  onClose,
}: KeypadProps) {
  const [digits, setDigits] = useState(initial === undefined ? '' : String(initial));
  // A pre-filled value is replaced by the first digit typed, like a selected field.
  const [fresh, setFresh] = useState(initial !== undefined);
  const bodyRef = useRef<HTMLDivElement>(null);
  const value = digits === '' ? null : Number(digits);
  const valid = value !== null && value <= MAX_QTY && (allowZero || value > 0);

  const press = (d: string) => {
    setDigits((cur) => (fresh ? d : cur.length >= 8 ? cur : cur === '0' ? d : cur + d));
    setFresh(false);
  };
  const back = () => {
    setDigits((cur) => cur.slice(0, -1));
    setFresh(false);
  };
  const confirm = () => {
    if (valid) onConfirm(value);
  };

  useEffect(() => {
    bodyRef.current?.focus();
  }, []);

  const onKey = (e: KeyboardEvent) => {
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') back();
    else if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') {
      e.preventDefault();
      confirm();
    } else return;
    e.stopPropagation();
  };

  return (
    <Dialog title={title} onClose={onClose}>
      <div class="keypad" ref={bodyRef} tabIndex={-1} onKeyDown={onKey}>
        <p class="muted">{hint}</p>
        <output class="keypad-display" aria-live="polite" aria-label="Number entered">
          {digits === '' ? '0' : Number(digits).toLocaleString('en')}
        </output>
        <div class="keypad-grid">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button type="button" class="key" key={d} onClick={() => press(d)}>
              {d}
            </button>
          ))}
          <button
            type="button"
            class="key key-clear"
            onClick={() => {
              setDigits('');
              setFresh(false);
            }}
            aria-label="Clear"
          >
            C
          </button>
          <button type="button" class="key" onClick={() => press('0')}>
            0
          </button>
          <button type="button" class="key key-back" onClick={back} aria-label="Delete last digit">
            <Icon name="back" />
          </button>
        </div>
        <Button
          variant="primary"
          class="btn-block btn-xl"
          icon="check"
          disabled={!valid}
          onClick={confirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
