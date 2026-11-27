import type { ButtonHTMLAttributes, ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { href } from '../app/router';
import { Icon, type IconName } from './Icon';

export function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max === 0 ? 0 : Math.round((value / max) * 100);
  return (
    <div
      class="progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${value} of ${max}, ${pct}%`}
    >
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'ok' | 'bad' | 'warn';
  children: ComponentChildren;
}) {
  return <span class={`badge badge-${tone}`}>{children}</span>;
}

export function LinkButton({
  to,
  icon,
  children,
  variant = 'secondary',
  class: cls = '',
  ...rest
}: {
  to: string;
  icon?: IconName;
  children: ComponentChildren;
  variant?: 'primary' | 'secondary' | 'ghost';
  class?: string;
  'aria-label'?: string;
  id?: string;
  'data-testid'?: string;
}) {
  return (
    <a class={`btn btn-${variant} ${cls}`} href={to} {...rest}>
      {icon && <Icon name={icon} />}
      <span>{children}</span>
    </a>
  );
}

export function Button({
  icon,
  children,
  variant = 'secondary',
  class: cls = '',
  ...rest
}: {
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  children: ComponentChildren;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" class={`btn btn-${variant} ${cls}`} {...rest}>
      {icon && <Icon name={icon} />}
      <span>{children}</span>
    </button>
  );
}

/** Native modal dialog: focus trap, Escape and inert background come from the platform. */
export function Dialog({
  title,
  onClose,
  children,
  label,
}: {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  label?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    // The dialog element is removed before this cleanup runs, so the browser cannot return focus
    // on its own. Remember the opener and put focus back there when the dialog goes away.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (d && !d.open) d.showModal();
    return () => {
      d?.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      class="sheet"
      aria-label={label ?? title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div class="sheet-body">
        <div class="sheet-head">
          <h2>{title}</h2>
          <button type="button" class="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Empty({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children?: ComponentChildren;
}) {
  return (
    <div class="empty">
      <Icon name={icon} size={36} />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

let firstPage = true;

/**
 * Per-view page title and focus. On a route change the screen's h1 takes focus, so keyboard and
 * screen-reader users start at the top of the new view instead of wherever the old focus sat.
 * The first view after loading the app keeps the browser's own focus, and the Count screen keeps
 * the scan field (see `keepFocus`).
 */
export function usePage(title: string, opts: { keepFocus?: boolean } = {}): void {
  useEffect(() => {
    document.title =
      title === 'Stockroom' ? 'Stockroom: offline stock-taking' : `${title} | Stockroom`;
  }, [title]);
  useEffect(() => {
    if (firstPage) {
      firstPage = false;
      return;
    }
    if (opts.keepFocus) return;
    const h1 = [...document.querySelectorAll<HTMLElement>('main h1')].find(
      (h) => !h.closest('.print-only'),
    );
    if (h1) {
      h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    }
  }, []);
}

/** True while the media query matches. Used where the phone and wide layouts need different markup. */
export function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

export function BackLink({ to, children }: { to: string; children: ComponentChildren }) {
  return (
    <a class="back" href={to}>
      <Icon name="back" size={18} />
      {children}
    </a>
  );
}

export const sessionHref = (id: string, ...rest: string[]) => href('s', id, ...rest);

export function download(filename: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
