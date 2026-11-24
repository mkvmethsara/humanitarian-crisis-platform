interface SeverityBarProps {
  critical: number;
  warning: number;
  stable: number;
}

export default function SeverityBar({ critical, warning, stable }: SeverityBarProps) {
  const total = critical + warning + stable;
  const percentage = (value: number) => (total > 0 ? `${(value / total) * 100}%` : '0%');

  return (
    <div aria-label="Request severity breakdown" className="space-y-2.5">
      <div className="flex h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
        <span className="bg-red-400 transition-[width] duration-300" style={{ width: percentage(critical) }} />
        <span className="bg-amber-400 transition-[width] duration-300" style={{ width: percentage(warning) }} />
        <span className="bg-teal-400 transition-[width] duration-300" style={{ width: percentage(stable) }} />
      </div>
      <div className="tx-muted flex items-center justify-between text-[11px]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
          {critical} critical
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
          {warning} elevated
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
          {stable} stable
        </span>
      </div>
    </div>
  );
}