interface SeverityBarProps {
  critical: number;
  warning: number;
  stable: number;
}

export default function SeverityBar({ critical, warning, stable }: SeverityBarProps) {
  const total = critical + warning + stable;
  const percentage = (value: number) => (total > 0 ? `${(value / total) * 100}%` : '0%');

  return (
    <div aria-label="Request severity breakdown" className="space-y-2">
      <div className="flex h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
        <span className="bg-red-400" style={{ width: percentage(critical) }} />
        <span className="bg-amber-400" style={{ width: percentage(warning) }} />
        <span className="bg-cyan-400" style={{ width: percentage(stable) }} />
      </div>
      <div className="tx-muted flex justify-between font-mono text-[10px] uppercase tracking-wider">
        <span>{critical} critical</span>
        <span>{warning} elevated</span>
        <span>{stable} stable</span>
      </div>
    </div>
  );
}
