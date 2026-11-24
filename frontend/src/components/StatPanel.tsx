import { type ReactNode } from 'react';

interface StatPanelProps {
  label: string;
  code: string;
  tone: 'cyan' | 'red';
  value: number;
  pulse?: boolean;
  children: ReactNode;
}

const toneStyles = {
  cyan: {
    border: 'border-[var(--pill-cyan-ring)]',
    glow: 'shadow-[0_0_24px_rgba(34,211,238,0.08)]',
    value: 'text-[var(--pill-cyan-fg)]',
  },
  red: {
    border: 'border-[var(--pill-red-ring)]',
    glow: 'shadow-[0_0_24px_rgba(248,113,113,0.1)]',
    value: 'text-[var(--pill-red-fg)]',
  },
} as const;

export default function StatPanel({
  label,
  code,
  tone,
  value,
  pulse = false,
  children,
}: StatPanelProps) {
  const styles = toneStyles[tone];

  return (
    <section
      className={`ops-stat-panel relative overflow-hidden rounded-xl border ${styles.border} p-5 backdrop-blur-md ${styles.glow}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="tx-muted font-mono text-[10px] uppercase tracking-[0.2em]">{code}</p>
          <h2 className="tx-body mt-2 text-sm font-medium">{label}</h2>
        </div>
        {pulse && (
          <span
            className="mt-1 h-2 w-2 animate-pulse rounded-full bg-red-400 shadow-[0_0_10px_rgba(248,113,113,0.9)]"
            aria-label="Active critical requests"
          />
        )}
      </div>
      <p className={`mt-4 text-4xl font-semibold tracking-tight ${styles.value}`}>{value}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}
