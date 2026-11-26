/** Stockroom mark: barcode bars with an amber scan beam. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" fill="#14213D" />
      <g fill="#fff">
        <rect x="7" y="8" width="2" height="16" rx="0.5" />
        <rect x="11" y="8" width="1" height="16" />
        <rect x="14" y="8" width="3" height="16" rx="0.5" />
        <rect x="19" y="8" width="1" height="16" />
        <rect x="22" y="8" width="3" height="16" rx="0.5" />
      </g>
      <rect x="4" y="14.8" width="24" height="2.6" rx="1.3" fill="#FCA311" />
    </svg>
  );
}
