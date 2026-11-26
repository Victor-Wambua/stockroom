import type { ButtonHTMLAttributes, ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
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
    if (d && !d.open) d.showModal();
    return () => d?.close();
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
