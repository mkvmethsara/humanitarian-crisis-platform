interface AiRationalePopoverProps {
  recommendation?: string | null;
  confidence?: number | null;
  rationale?: string | null;
}

export default function AiRationalePopover({
  recommendation,
  confidence,
  rationale,
}: AiRationalePopoverProps) {
  return (
    <details className="mt-2 max-w-xs text-[11px]">
      <summary className="cursor-pointer list-none rounded-md border border-[var(--line)] bg-[var(--surface-2)] px-2 py-1.5 font-medium tx-muted hover:text-[var(--tx-head)]">
        AI recommendation: {recommendation || 'Unavailable'}
        {confidence !== undefined && confidence !== null && ` · ${Math.round(confidence * 100)}%`}
        <span className="ml-1 text-[var(--primary)]">Rationale</span>
      </summary>
      <p className="mt-1 rounded-md border border-[var(--line)] bg-[var(--surface)] p-2 leading-5 tx-body">
        {rationale || 'No supporting rationale was recorded.'}
      </p>
    </details>
  );
}
