import { type ReactNode } from 'react';

interface StatPanelProps {
  label: string;
  code?: string;
  tone: 'cyan' | 'teal' | 'red';
  value: number;
  pulse?: boolean;
  children?: ReactNode;
}

const toneStyles = {
  cyan: {
    glow: 'bg-teal-400/15',
    value: 'tx-head',
    dot: 'bg-teal-400',
  },
  teal: {
    glow: 'bg-teal-400/15',
    value: 'tx-head',
    dot: 'bg-teal-400',
  },
  red: {
    glow: 'bg-red-400/15',
    value: 'fg-red',
    dot: 'bg-red-400',
  },
} as const;

export default function StatPanel({
  label,
  tone,
  value,
  pulse = false,
  children,
}: StatPanelProps) {
  const styles = toneStyles[tone];
  const valueClass = tone === 'red' && value > 0 ? styles.value : 'tx-head';

  return (
    <section className="ha-card ha-card-lift relative flex flex-col justify-between overflow-hidden rounded-3xl p-5">
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl ${styles.glow}`}
      />

      <div className="relative z-10 flex items-center justify-between gap-3">
        <h2 className="tx-muted text-xs font-medium uppercase tracking-wider">{label}</h2>
        {pulse && (
          <span className="relative flex h-2.5 w-2.5" aria-label="Active critical requests">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400/75" />
            <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${styles.dot}`} />
          </span>
        )}
      </div>

      <p className={`relative z-10 mt-3 text-3xl font-semibold tracking-tight tabular-nums ${valueClass}`}>
        {value.toLocaleString()}
      </p>

      {children && <div className="relative z-10 mt-4">{children}</div>}
    </section>
  );
}