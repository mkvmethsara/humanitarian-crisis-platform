import { normalizeRequestStatus } from '../utils/requestStatus';

const statusPresentation = {
  PENDING: { label: 'Pending / Open', color: 'pill-amber' },
  VERIFIED: { label: 'Verified', color: 'pill-blue' },
  ASSIGNED: { label: 'Assigned', color: 'pill-violet' },
  ACKNOWLEDGED: { label: 'Acknowledged', color: 'pill-cyan' },
  'EN ROUTE': { label: 'En Route', color: 'pill-orange' },
  RESOLVED: { label: 'Resolved', color: 'pill-green' },
  CLOSED: { label: 'Closed', color: 'pill-slate' },
};

export const RequestStatusBadge = ({ status }: { status: number | string | null | undefined }) => {
  const normalized = normalizeRequestStatus(status);
  const presentation = statusPresentation[normalized];

  return (
    <span className={`ha-pill ${presentation.color} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {presentation.label}
    </span>
  );
};
