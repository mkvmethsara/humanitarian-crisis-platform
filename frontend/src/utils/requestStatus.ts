export type RequestLifecycleStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'ASSIGNED'
  | 'ACKNOWLEDGED'
  | 'EN ROUTE'
  | 'RESOLVED'
  | 'CLOSED';

type RequestStatusValue = number | string | null | undefined;

const numericStatuses: Record<number, RequestLifecycleStatus> = {
  0: 'PENDING',
  1: 'VERIFIED',
  2: 'ASSIGNED',
  3: 'RESOLVED',
  4: 'CLOSED',
  5: 'ACKNOWLEDGED',
  6: 'EN ROUTE',
};

export const normalizeRequestStatus = (status: RequestStatusValue): RequestLifecycleStatus => {
  if (typeof status === 'number') {
    return numericStatuses[status] ?? 'PENDING';
  }

  const normalized = (status ?? '').trim().toLowerCase().replace(/[\s_-]/g, '');
  if (/^\d+$/.test(normalized)) {
    return numericStatuses[Number(normalized)] ?? 'PENDING';
  }

  switch (normalized) {
    case 'open':
    case 'pending':
      return 'PENDING';
    case 'verified':
      return 'VERIFIED';
    case 'assigned':
      return 'ASSIGNED';
    case 'acknowledged':
      return 'ACKNOWLEDGED';
    case 'enroute':
      return 'EN ROUTE';
    case 'resolved':
      return 'RESOLVED';
    case 'closed':
      return 'CLOSED';
    default:
      return 'PENDING';
  }
};
