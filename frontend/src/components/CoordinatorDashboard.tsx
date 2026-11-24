import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import axiosClient from '../api/axiosClient';
import Sidebar from './Sidebar';
import 'leaflet/dist/leaflet.css';
import { useSignalR } from '../hooks/useSignalR';
import { useAuth } from '../context/AuthContext';
import SeverityBar from './SeverityBar';
import StatPanel from './StatPanel';
import ThemeToggle from './ThemeToggle';
import { countUnresolvedCriticalRequests } from '../utils/requestStatus';
import { Link } from 'react-router-dom';
import AiDecisionReviewControl, { type AiDecisionAuditLog } from './AiDecisionReviewControl';
import AiRationalePopover from './AiRationalePopover';
import CaseTimelineModal, { type CaseTimelineRequest } from './CaseTimelineModal';

interface AssistanceRequest {
  id: string;
  title: string;
  description: string;
  severity: number;
  crisisType: string;
  latitude: number;
  longitude: number;
  priorityScore?: number;
  isSuspicious?: boolean;
  anomalyReason?: string | null;
  contactNumber?: string;
  aiRecommendation?: string | null;
  aiConfidence?: number | null;
  aiRationale?: string | null;
  status: number | string;
  volunteerId?: string | null;
  isEscalated?: boolean;
  escalationReason?: string | null;
  escalatedAt?: string | null;
  mergedIntoRequestId?: string | null;
  createdAt?: string;
}

interface Volunteer {
  id: string;
  userId?: string | null;
  fullName: string;
  contactNumber: string;
  isAvailable: boolean;
  isVerified: boolean;
}

interface CrisisBriefing {
  executiveSummary: string;
  keyRisks: string[];
  priorityActions: string[];
  resourceBottlenecks: string[];
  timestamp: string;
  source: string;
}

interface CoordinatorOperationalSummary {
  totals: {
    openRequests: number;
    overdueRequests: number;
    escalatedRequests: number;
    resolvedRequests: number;
  };
  volunteerWorkloads: Array<{
    volunteerId: number;
    fullName: string;
    activeAssignmentCount: number;
    completedAssignmentCount: number;
    isAvailable: boolean;
  }>;
  resourceShortages: Array<{
    id: string;
    name: string;
    category: string;
    availableQuantity: number;
    minimumThreshold: number;
    unit: string;
    location: string;
  }>;
}

const normalizeSeverity = (severity: number | string): number => {
  if (typeof severity === 'number') return severity;
  const severityLevels: Record<string, number> = { low: 0, medium: 1, high: 2, critical: 3 };
  return severityLevels[severity.toLowerCase()] ?? 0;
};

const OVERDUE_THRESHOLD_MS = 2 * 60 * 60 * 1000;

export default function CoordinatorDashboard() {
  const { userEmail, userRole } = useAuth();
  const token = localStorage.getItem('jwt');
  const connection = useSignalR();
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [aiDecisionAuditLogs, setAiDecisionAuditLogs] = useState<AiDecisionAuditLog[]>([]);
  const [sortByPriority, setSortByPriority] = useState(false);
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [operationalSummary, setOperationalSummary] = useState<CoordinatorOperationalSummary | null>(null);
  const [isLoading, setIsLoading] = useState(token !== null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    token ? null : 'Your session has expired. Please log in to view requests.',
  );

  const [selectedRequest, setSelectedRequest] = useState<AssistanceRequest | null>(null);
  const [timelineRequest, setTimelineRequest] = useState<CaseTimelineRequest | null>(null);
  const [selectedVolunteerId, setSelectedVolunteerId] = useState<string>('');
  const [isDispatching, setIsDispatching] = useState(false);
  const [dispatchSuccess, setDispatchSuccess] = useState<string | null>(null);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [briefing, setBriefing] = useState<CrisisBriefing | null>(null);
  const [isBriefingLoading, setIsBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);
  type CaseQuickFilter = 'all' | 'open' | 'overdue' | 'escalated' | 'unresolved';
  const [caseFilter, setCaseFilter] = useState<CaseQuickFilter>('all');
  const [escalateRequest, setEscalateRequest] = useState<AssistanceRequest | null>(null);
  const [escalationReason, setEscalationReason] = useState('');
  const [mergeRequest, setMergeRequest] = useState<AssistanceRequest | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [caseActionError, setCaseActionError] = useState<string | null>(null);

  const fetchData = useCallback(async (signal?: AbortSignal) => {
    if (!token) {
      return;
    }

    try {
      const [requestsRes, volunteersRes, summaryRes, auditLogsRes] = await Promise.all([
        axiosClient.get<AssistanceRequest[]>('/assistancerequests', { signal }),
        axiosClient.get<Volunteer[]>('/volunteers', { signal })
          .catch(() => ({ data: [] as Volunteer[] })),
        axiosClient.get<CoordinatorOperationalSummary>('/coordinator/operational-summary', { signal }),
        axiosClient.get<{ auditLogs: AiDecisionAuditLog[] }>('/AiDecisionAuditLogs', { signal }),
      ]);

      setRequests(requestsRes.data);
      setVolunteers(volunteersRes.data);
      setOperationalSummary(summaryRes.data);
      setAiDecisionAuditLogs(auditLogsRes.data.auditLogs);
      setErrorMessage(null);
    } catch (error: unknown) {
      if (axios.isCancel(error)) {
        return;
      }
      setErrorMessage('Unable to load coordinator operations. Please try again.');
    } finally {
      if (!signal || !signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchData(controller.signal);
    return () => controller.abort();
  }, [fetchData]);

  useEffect(() => {
    const handleRequestUpdate = () => {
      void fetchData();
    };
    window.addEventListener('ha:request-updated', handleRequestUpdate);
    return () => window.removeEventListener('ha:request-updated', handleRequestUpdate);
  }, [fetchData]);

  const handleOpenDispatchModal = (request: AssistanceRequest) => {
    setSelectedRequest(request);
    setSelectedVolunteerId(request.volunteerId || '');
    setDispatchError(null);
    setDispatchSuccess(null);
  };

  const handleCloseDispatchModal = () => {
    setSelectedRequest(null);
    setSelectedVolunteerId('');
    setDispatchError(null);
    setDispatchSuccess(null);
  };

  const handleDispatch = async () => {
    if (!selectedRequest || !selectedVolunteerId) {
      setDispatchError('Please select or enter a volunteer ID.');
      return;
    }

    setIsDispatching(true);
    setDispatchError(null);
    setDispatchSuccess(null);

    try {
      await axiosClient.put(
        `/assistancerequests/${selectedRequest.id}/dispatch`,
        { volunteerId: selectedVolunteerId },
      );

      setRequests((prev) =>
        prev.map((req) =>
          req.id === selectedRequest.id
            ? { ...req, volunteerId: selectedVolunteerId, status: 'Assigned' }
            : req
        )
      );

      setDispatchSuccess('Volunteer dispatched successfully!');
      setTimeout(() => {
        handleCloseDispatchModal();
      }, 1500);
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const responseMessage =
          typeof error.response?.data === 'string'
            ? error.response.data
            : error.response?.data?.message;
        setDispatchError(responseMessage || 'Failed to dispatch volunteer. Please try again.');
      } else {
        setDispatchError('Failed to dispatch volunteer. Please try again.');
      }
    } finally {
      setIsDispatching(false);
    }
  };

  const handleEscalate = async () => {
    if (!escalateRequest || !escalationReason.trim()) {
      setCaseActionError('Escalation reason is required.');
      return;
    }
    try {
      await axiosClient.post(`/assistancerequests/${escalateRequest.id}/escalate`, {
        reason: escalationReason.trim(),
      });
      setRequests((current) => current.map((request) =>
        request.id === escalateRequest.id
          ? { ...request, isEscalated: true, escalationReason: escalationReason.trim(), severity: 3 }
          : request));
      setEscalateRequest(null);
      setEscalationReason('');
      setCaseActionError(null);
    } catch (error: unknown) {
      setCaseActionError(axios.isAxiosError(error)
        ? String(error.response?.data?.message ?? 'Unable to escalate case.')
        : 'Unable to escalate case.');
    }
  };

  const handleMerge = async () => {
    if (!mergeRequest || !mergeTargetId) {
      setCaseActionError('Select an active target request.');
      return;
    }
    try {
      await axiosClient.post(`/assistancerequests/${mergeRequest.id}/merge`, {
        targetRequestId: mergeTargetId,
      });
      setRequests((current) => current.map((request) =>
        request.id === mergeRequest.id
          ? { ...request, status: 'Closed', mergedIntoRequestId: mergeTargetId }
          : request));
      setMergeRequest(null);
      setMergeTargetId('');
      setCaseActionError(null);
    } catch (error: unknown) {
      setCaseActionError(axios.isAxiosError(error)
        ? String(error.response?.data?.message ?? 'Unable to merge case.')
        : 'Unable to merge case.');
    }
  };
  const handleAiDecisionReviewed = (updatedLog: AiDecisionAuditLog) => {
    setAiDecisionAuditLogs((currentLogs) =>
      currentLogs.map((log) => log.id === updatedLog.id ? updatedLog : log),
    );
    if (updatedLog.humanDecision === 'Modified' && updatedLog.finalDecisionValue) {
      const severity = normalizeSeverity(updatedLog.finalDecisionValue);
      setRequests((currentRequests) =>
        currentRequests.map((request) =>
          request.id === updatedLog.assistanceRequestId ? { ...request, severity } : request,
        ),
      );
    }
  };

  const pendingAiLogByRequest = new Map<string, AiDecisionAuditLog>();
  for (const log of aiDecisionAuditLogs) {
    if (log.humanDecision === 'Pending' && !pendingAiLogByRequest.has(log.assistanceRequestId)) {
      pendingAiLogByRequest.set(log.assistanceRequestId, log);
    }
  }

  const generateBriefing = async () => {
    setIsBriefingLoading(true);
    setBriefingError(null);
    try {
      const response = await axiosClient.post<CrisisBriefing>('/ai/crisis-summary');
      setBriefing(response.data);
    } catch (error) {
      console.error('Unable to generate crisis briefing:', error);
      setBriefingError('Unable to generate the AI briefing. Please try again.');
    } finally {
      setIsBriefingLoading(false);
    }
  };

  const criticalRequestsCount = countUnresolvedCriticalRequests(requests);
  const warningRequestsCount = requests.filter((request) => normalizeSeverity(request.severity) === 2).length;
  const stableRequestsCount = requests.length - criticalRequestsCount - warningRequestsCount;
  const hasCritical = criticalRequestsCount > 0;
  const normalizeStatus = (status: number | string) =>
    typeof status === 'number'
      ? ['Pending', 'Verified', 'Assigned', 'Resolved', 'Closed', 'Acknowledged', 'EnRoute'][status] ?? 'Pending'
      : status;
  const isUnresolved = (request: AssistanceRequest) =>
    !['Resolved', 'Closed'].includes(normalizeStatus(request.status));
  const now = Date.now();
  const filteredRequests = requests.filter((request) => {
    if (caseFilter === 'open') return isUnresolved(request);
    if (caseFilter === 'unresolved') return isUnresolved(request);
    if (caseFilter === 'escalated') return Boolean(request.isEscalated);
    if (caseFilter === 'overdue') {
      if (!isUnresolved(request) || !request.createdAt) return false;
      return now - new Date(request.createdAt).getTime() > OVERDUE_THRESHOLD_MS;
    }
    return true;
  });
  const sortedRequests = sortByPriority
    ? [...filteredRequests].sort((a, b) => (b.priorityScore ?? 0) - (a.priorityScore ?? 0))
    : filteredRequests;

  return (
    <div className="ops-command-page ha-page relative flex h-screen overflow-hidden font-sans">
      <style>{`
        .ops-command-page {
          background: var(--page);
          color: var(--tx-body);
        }
        :root[data-theme="dark"] .ops-command-page {
          background: #020617;
          color: #e2e8f0;
        }
        :root[data-theme="light"] .ops-command-grid,
        :root[data-theme="light"] .ops-command-glow {
          display: none;
        }
        .ops-stat-panel {
          background: var(--surface);
        }
        :root[data-theme="dark"] .ops-stat-panel {
          background: rgba(15, 23, 42, 0.8);
        }
        .ops-command-main {
          background: var(--page);
        }
        :root[data-theme="dark"] .ops-command-main {
          background: #050b17;
        }
        .coordinator-map .leaflet-container {
          background: #08111f;
          font-family: inherit;
        }
        .coordinator-map .leaflet-tile-pane {
          filter: grayscale(0.8) brightness(0.5) sepia(0.4) hue-rotate(180deg) saturate(1.5);
        }
        .coordinator-map .leaflet-control-attribution {
          background: rgb(5 11 23 / 75%);
          color: #64748b;
          font-size: 10px;
        }
        .coordinator-map .leaflet-control-attribution a {
          color: #94a3b8;
        }
        .coordinator-tactical-marker {
          background: transparent;
          border: 0;
        }
        .coordinator-hotspot {
          position: relative;
          display: block;
          width: 12px;
          height: 12px;
        }
        .coordinator-hotspot-halo {
          position: absolute;
          inset: -12px;
          border-radius: 9999px;
          background: rgb(239 68 68 / 20%);
          filter: blur(6px);
        }
        .coordinator-hotspot-pulse {
          position: absolute;
          inset: -8px;
          border: 1px solid rgb(239 68 68 / 60%);
          border-radius: 9999px;
          animation: coordinator-hotspot-pulse 1.8s ease-out infinite;
        }
        .coordinator-hotspot-dot {
          position: relative;
          display: block;
          width: 10px;
          height: 10px;
          border-radius: 9999px;
          background: #ef4444;
          box-shadow: 0 0 12px 3px rgb(239 68 68 / 90%);
        }
        .coordinator-watchpoint {
          display: grid;
          width: 16px;
          height: 16px;
          place-items: center;
          border: 1px solid rgb(251 191 36 / 70%);
          border-radius: 3px;
          background: rgb(251 191 36 / 20%);
          color: #fcd34d;
          font: 700 9px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
          box-shadow: 0 0 10px rgb(251 191 36 / 60%);
        }
        @keyframes coordinator-hotspot-pulse {
          0% { opacity: 0.8; transform: scale(0.75); }
          100% { opacity: 0; transform: scale(1.5); }
        }
      `}</style>
      <div
        aria-hidden="true"
        className="ops-command-glow pointer-events-none absolute -top-40 right-0 h-96 w-96 rounded-full bg-red-600/10 blur-3xl"
      />

      <Sidebar activeTab="operations" criticalRequestsCount={criticalRequestsCount} />

      <main className="ops-command-main relative flex flex-1 flex-col overflow-hidden">
        <div className="ops-command-grid pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_70%,transparent_100%)]" aria-hidden="true"></div>
        <header className="ha-header relative flex h-16 flex-shrink-0 items-center justify-between px-6 backdrop-blur-md">
          <nav aria-label="Breadcrumb" className="tx-muted font-mono text-xs uppercase tracking-[0.2em]">
            Human Aid <span className="tx-faint mx-2">/</span>
            <span className="tx-head font-semibold">Response Command</span>
          </nav>
          <div className="flex items-center gap-4">
            <div className="tx-strong flex items-center rounded-md border border-[var(--line-btn)] bg-[var(--surface-2)] px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider">
              <span className="relative mr-2 flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
              </span>
              System connected
              <span className="tx-muted ml-3 border-l border-[var(--line-btn)] pl-3">Prototype</span>
            </div>
            <div className="flex items-center gap-3 border-l border-[var(--line)] pl-4">
              <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--line-btn)] bg-[var(--surface-2)] font-mono text-xs font-bold text-[var(--primary)]">
                {userEmail.slice(0, 2).toUpperCase() || 'U'}
              </div>
              <ThemeToggle />
              <div className="hidden md:block">
                <div className="tx-head text-sm font-semibold">{userEmail || 'User'}</div>
                <div className="tx-muted font-mono text-[10px] uppercase tracking-wider">{userRole || 'User'}</div>
              </div>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-auto p-6 lg:p-8">
          <div className="mx-auto max-w-7xl space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.3em] text-[var(--link)]">
                  {'// Theater: Western Province'}
                </p>
                <h1 className="tx-head mt-1 text-2xl font-semibold tracking-tight text-balance">
                  Operations Overview
                </h1>
                <p className="tx-muted mt-1 text-sm">
                  A concise view of current response activity across the Western Province.
                </p>
              </div>
              {hasCritical && !isLoading && !errorMessage && (
                <div
                  role="status"
                  className="flex animate-pulse items-center gap-2 rounded-md border border-[var(--pill-red-ring)] bg-[var(--pill-red-bg)] px-3 py-2 font-mono text-xs uppercase tracking-widest text-[var(--pill-red-fg)] shadow-[0_0_24px_rgba(239,68,68,0.2)]"
                >
                  <span className="h-2 w-2 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,1)]" />
                  Critical incidents active
                </div>
              )}
              <button
                type="button"
                onClick={() => void generateBriefing()}
                disabled={isBriefingLoading}
                className="ha-pill pill-cyan rounded-md px-4 py-2.5 text-xs font-semibold uppercase tracking-wider transition hover:brightness-95 disabled:opacity-60"
              >
                {isBriefingLoading ? 'Generating...' : 'Generate AI Crisis Briefing'}
              </button>
            </div>

            {briefingError && (
              <div role="alert" className="rounded-md border border-[var(--pill-red-ring)] bg-[var(--pill-red-bg)] px-4 py-3 text-sm text-[var(--pill-red-fg)]">
                {briefingError}
              </div>
            )}
            {briefing && (
              <section className="ha-card rounded-xl p-5" aria-live="polite">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="tx-head text-sm font-semibold">AI Executive Crisis Briefing</h2>
                    <p className="tx-muted mt-1 font-mono text-[10px] uppercase tracking-wider">
                      {new Date(briefing.timestamp).toLocaleString()} · {briefing.source === 'fallback' ? 'Deterministic fallback' : 'Gemini'}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(
                        `${briefing.executiveSummary}\n\nKey Risks:\n${briefing.keyRisks.map((item) => `- ${item}`).join('\n')}\n\nPriority Actions:\n${briefing.priorityActions.map((item) => `- ${item}`).join('\n')}\n\nResource Bottlenecks:\n${briefing.resourceBottlenecks.map((item) => `- ${item}`).join('\n')}`,
                      )}
                      className="btn-ghost rounded-md px-3 py-2 text-xs"
                    >
                      Copy
                    </button>
                    <button type="button" onClick={() => void generateBriefing()} className="btn-ghost rounded-md px-3 py-2 text-xs">
                      Refresh
                    </button>
                  </div>
                </div>
                <p className="tx-body mt-4 text-sm leading-6">{briefing.executiveSummary}</p>
                <div className="mt-5 grid gap-4 md:grid-cols-3">
                  {[
                    ['Key Risks', briefing.keyRisks],
                    ['Priority Actions', briefing.priorityActions],
                    ['Resource Bottlenecks', briefing.resourceBottlenecks],
                  ].map(([title, items]) => (
                    <div key={String(title)} className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-4">
                      <h3 className="text-sm font-semibold text-[var(--link)]">{title}</h3>
                      <ul className="tx-muted mt-2 list-disc space-y-1 pl-5 text-xs leading-5">
                        {(items as string[]).map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {isLoading && (
              <div
                role="status"
                className="relative overflow-hidden rounded-lg border border-[var(--pill-cyan-ring)] bg-[var(--pill-cyan-bg)] p-4 font-mono text-xs uppercase tracking-widest text-[var(--pill-cyan-fg)] backdrop-blur-md"
              >
                <span className="absolute inset-y-0 left-0 w-1/3 animate-pulse bg-gradient-to-r from-transparent via-cyan-400/15 to-transparent" />
                <span className="relative">Loading assistance requests...</span>
              </div>
            )}
            {errorMessage && (
              <div
                role="alert"
                className="flex items-center gap-3 rounded-lg border border-[var(--pill-red-ring)] bg-[var(--pill-red-bg)] p-4 text-sm text-[var(--pill-red-fg)] shadow-[0_0_24px_rgba(239,68,68,0.1)] backdrop-blur-md"
              >
                <span className="h-2 w-2 flex-shrink-0 animate-pulse rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,1)]" />
                {errorMessage}
              </div>
            )}

            {!isLoading && !errorMessage && (
              <>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <StatPanel label="Total requests" code="REQ-ALL" tone="cyan" value={requests.length}>
                    <SeverityBar
                      critical={criticalRequestsCount}
                      warning={warningRequestsCount}
                      stable={stableRequestsCount}
                    />
                  </StatPanel>
                  <StatPanel
                    label="Critical requests"
                    code="SEV-3"
                    tone="red"
                    value={criticalRequestsCount}
                    pulse={hasCritical}
                  >
                    <p className="tx-muted font-mono text-[11px] uppercase tracking-wider">
                      {hasCritical ? 'Immediate dispatch required' : 'No critical incidents'}
                    </p>
                  </StatPanel>
                  <StatPanel label="Requests on map" code="GEO-TRK" tone="cyan" value={requests.length}>
                    <p className="tx-muted font-mono text-[11px] uppercase tracking-wider">
                      <span className="text-[var(--fg-amber)]">{warningRequestsCount}</span> elevated ·{' '}
                      <span className="text-[var(--pill-cyan-fg)]">{stableRequestsCount}</span> stable
                    </p>
                  </StatPanel>
                </div>

                {operationalSummary && (
                  <div className="grid gap-4 lg:grid-cols-2">
                    <section className="ha-card rounded-xl p-5" aria-labelledby="volunteer-workload-heading">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h2 id="volunteer-workload-heading" className="tx-head text-sm font-semibold">
                            Volunteer Workload
                          </h2>
                          <p className="tx-muted mt-1 text-xs">Active and completed assignments by volunteer</p>
                        </div>
                        <Link to="/volunteers" className="text-xs font-semibold text-[var(--link)] hover:text-[var(--link-hover)]">
                          View volunteers
                        </Link>
                      </div>
                      <div className="mt-4 space-y-2">
                        {operationalSummary.volunteerWorkloads.length === 0 ? (
                          <p className="tx-muted rounded-lg bg-[var(--surface-2)] p-3 text-sm">No volunteer workload data available.</p>
                        ) : (
                          operationalSummary.volunteerWorkloads.slice(0, 5).map((volunteer) => (
                            <div key={volunteer.volunteerId} className="ha-row flex items-center justify-between gap-3 rounded-lg p-2.5">
                              <div className="min-w-0">
                                <p className="tx-head truncate text-sm font-medium">{volunteer.fullName}</p>
                                <p className="tx-muted mt-0.5 text-xs">
                                  {volunteer.activeAssignmentCount} active · {volunteer.completedAssignmentCount} completed
                                </p>
                              </div>
                              <span className={`ha-pill rounded-full px-2.5 py-1 text-[11px] font-medium ${volunteer.isAvailable ? 'pill-green' : 'pill-amber'}`}>
                                {volunteer.isAvailable ? 'Available' : 'Unavailable'}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </section>

                    <section className="ha-card rounded-xl p-5" aria-labelledby="resource-shortages-heading">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h2 id="resource-shortages-heading" className="tx-head text-sm font-semibold">
                            Resource Shortages
                          </h2>
                          <p className="tx-muted mt-1 text-xs">Items at or below their available-stock threshold</p>
                        </div>
                        <Link to="/inventory" className="text-xs font-semibold text-[var(--link)] hover:text-[var(--link-hover)]">
                          Open inventory
                        </Link>
                      </div>
                      <div className="mt-4 space-y-2">
                        {operationalSummary.resourceShortages.length === 0 ? (
                          <p className="tx-muted rounded-lg bg-[var(--surface-2)] p-3 text-sm">No inventory shortages reported.</p>
                        ) : (
                          operationalSummary.resourceShortages.slice(0, 5).map((item) => (
                            <div key={item.id} className="ha-row flex items-center justify-between gap-3 rounded-lg p-2.5">
                              <div className="min-w-0">
                                <p className="tx-head truncate text-sm font-medium">{item.name}</p>
                                <p className="tx-muted mt-0.5 truncate text-xs">{item.category} · {item.location}</p>
                              </div>
                              <span className="ha-pill pill-red rounded-full px-2.5 py-1 text-[11px] font-medium">
                                {item.availableQuantity} / {item.minimumThreshold} {item.unit}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </section>
                  </div>
                )}

                <div className="ha-card rounded-xl p-6">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <h3 className="tx-head text-lg font-bold">Active Emergency Requests</h3>
                    <label className="tx-muted text-xs">
                      <span className="mr-2">Sort</span>
                      <select
                        value={sortByPriority ? 'priority' : 'default'}
                        onChange={(event) => setSortByPriority(event.target.value === 'priority')}
                        className="ha-card tx-head rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-[var(--primary)]"
                      >
                        <option value="default">Default</option>
                        <option value="priority">Highest priority score</option>
                      </select>
                    </label>
                  </div>
                  <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Case quick filters">
                    {(['all', 'open', 'overdue', 'escalated', 'unresolved'] as CaseQuickFilter[]).map((filter) => (
                      <button
                        key={filter}
                        type="button"
                        onClick={() => setCaseFilter(filter)}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                          caseFilter === filter ? 'bg-[var(--primary)] text-white' : 'btn-ghost'
                        }`}
                      >
                        {filter[0].toUpperCase() + filter.slice(1)}
                      </button>
                    ))}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="tx-body w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="ha-thead border-b border-[var(--line-soft)] font-semibold tx-muted">
                          <th className="p-3">ID</th>
                          <th className="p-3">Title</th>
                          <th className="p-3">Crisis Type</th>
                          <th className="p-3">Severity</th>
                          <th className="p-3">Priority</th>
                          <th className="p-3">Assigned Volunteer</th>
                          <th className="p-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedRequests.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="tx-muted p-4 text-center">No requests available.</td>
                          </tr>
                        ) : (
                          sortedRequests.map((req) => {
                            const pendingAiLog = pendingAiLogByRequest.get(req.id);
                            return (
                            <tr key={req.id} className="ha-row border-b border-[var(--line-soft)] transition-colors">
                              <td className="p-3 font-medium">#{req.id}</td>
                              <td className="p-3">
                                <div className="tx-head font-semibold">{req.title}</div>
                                <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Request status badges">
                                  {req.isEscalated && (
                                    <span
                                      title={req.escalationReason ?? 'Escalated case'}
                                      className="ha-pill pill-red inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold"
                                    >
                                      ESCALATED
                                    </span>
                                  )}
                                  {req.createdAt && isUnresolved(req) && Date.now() - new Date(req.createdAt).getTime() > OVERDUE_THRESHOLD_MS && (
                                    <span className="ha-pill pill-amber inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold">
                                      OVERDUE
                                    </span>
                                  )}
                                  {req.mergedIntoRequestId && (
                                    <span
                                      title={`Target request ID: ${req.mergedIntoRequestId}`}
                                      className="ha-pill pill-violet inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold"
                                    >
                                      MERGED
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="p-3">{req.crisisType}</td>
                              <td className="p-3">
                                <span className={`ha-pill rounded-full px-2 py-1 text-xs font-bold ${
                                  normalizeSeverity(req.severity) === 3 ? 'pill-red' :
                                  normalizeSeverity(req.severity) === 2 ? 'pill-orange' :
                                  'pill-blue'
                                }`}>
                                  {normalizeSeverity(req.severity) === 3 ? 'Critical' : normalizeSeverity(req.severity) === 2 ? 'High' : 'Normal'}
                                </span>
                                <AiRationalePopover
                                  recommendation={req.aiRecommendation ?? pendingAiLog?.aiRecommendation}
                                  confidence={req.aiConfidence ?? pendingAiLog?.confidenceScore}
                                  rationale={req.aiRationale}
                                />
                                {pendingAiLog && (
                                  <AiDecisionReviewControl
                                    auditLog={pendingAiLog}
                                    onReviewed={handleAiDecisionReviewed}
                                  />
                                )}
                              </td>
                              <td className="p-3">
                                <div className="flex flex-col items-start gap-1">
                                  <span className="tx-strong font-mono text-xs font-semibold">Score: {req.priorityScore ?? 0}/100</span>
                                  {req.isSuspicious && (
                                    <span
                                      title={req.anomalyReason ?? 'Coordinator review required'}
                                      className="ha-pill pill-red rounded-full px-2 py-1 text-[11px] font-semibold"
                                    >
                                      Suspicious / Review Required
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="p-3">
                                {req.volunteerId ? (
                                  <span className="ha-pill pill-green rounded-md px-2 py-1 text-xs font-semibold">
                                    Assigned
                                  </span>
                                ) : (
                                  <span className="tx-muted text-xs font-medium">Unassigned</span>
                                )}
                              </td>
<td className="p-3 text-right">
                                <div className="flex flex-wrap justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setTimelineRequest({ id: req.id, title: req.title })}
                                    className="btn-ghost rounded-lg px-3 py-1.5 text-xs font-semibold"
                                  >
                                    View Timeline
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => { setCaseActionError(null); setEscalationReason(req.escalationReason ?? ''); setEscalateRequest(req); }}
                                    className="btn-red rounded-lg px-2.5 py-1.5 text-[11px] font-bold"
                                  >
                                    Escalate
                                  </button>
                                  <button
                                    type="button"
                                    disabled={['Resolved', 'Closed'].includes(normalizeStatus(req.status))}
                                    onClick={() => { setCaseActionError(null); setMergeTargetId(''); setMergeRequest(req); }}
                                    className="ha-pill pill-violet rounded-lg px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-40"
                                  >
                                    Merge Case
                                  </button>
                                  <button
                                    onClick={() => handleOpenDispatchModal(req)}
                                    className="rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[var(--primary-hover)]"
                                  >
                                    {req.volunteerId ? 'Re-assign' : 'Dispatch'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <footer className="ha-bt tx-muted flex h-9 flex-shrink-0 items-center justify-between bg-[var(--surface)] px-6 font-mono text-[10px] uppercase tracking-widest backdrop-blur-md">
          <span>Data source: Assistance Requests API</span>
          <span className="flex items-center gap-2">
            Realtime feed
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connection ? 'bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,1)]' : 'bg-slate-600'
              }`}
            />
            <span className={connection ? 'text-[var(--pill-cyan-fg)]' : 'tx-muted'}>{connection ? 'On' : 'Off'}</span>
          </span>
        </footer>
      </main>

      {escalateRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">Escalate Case</h3>
            <p className="text-sm text-slate-600">{escalateRequest.title}</p>
            <textarea
              value={escalationReason}
              onChange={(event) => setEscalationReason(event.target.value)}
              placeholder="Reason for escalation"
              className="min-h-24 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900"
            />
            {caseActionError && <p className="text-xs font-medium text-red-700">{caseActionError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEscalateRequest(null)} className="rounded-lg px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="button" onClick={() => void handleEscalate()} className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white">Confirm Escalation</button>
            </div>
          </div>
        </div>
      )}

      {mergeRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">Merge Case</h3>
            <p className="text-sm text-slate-600">Merge <strong>{mergeRequest.title}</strong> into an active request.</p>
            <select
              value={mergeTargetId}
              onChange={(event) => setMergeTargetId(event.target.value)}
              className="w-full rounded-lg border border-slate-300 p-2.5 text-sm text-slate-900"
            >
              <option value="">Select active target request</option>
              {requests.filter((request) =>
                request.id !== mergeRequest.id &&
                !['Resolved', 'Closed'].includes(normalizeStatus(request.status)))
                .map((request) => (
                  <option key={request.id} value={request.id}>#{request.id.slice(0, 8)} - {request.title}</option>
                ))}
            </select>
            {caseActionError && <p className="text-xs font-medium text-red-700">{caseActionError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMergeRequest(null)} className="rounded-lg px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="button" onClick={() => void handleMerge()} className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-bold text-white">Merge Case</button>
            </div>
          </div>
        </div>
      )}

      {selectedRequest && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">Dispatch Volunteer</h3>
              <button
                onClick={handleCloseDispatchModal}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 text-sm text-slate-600">
              <p><strong className="text-slate-900">Request ID:</strong> #{selectedRequest.id}</p>
              <p><strong className="text-slate-900">Title:</strong> {selectedRequest.title}</p>
              <p><strong className="text-slate-900">Description:</strong> {selectedRequest.description}</p>
            </div>

            <div className="space-y-2">
              <label htmlFor="volunteer-select" className="block text-sm font-semibold text-slate-700">
                Select Available Volunteer
              </label>
              {volunteers.filter((volunteer) => volunteer.isVerified && volunteer.isAvailable && volunteer.userId).length > 0 ? (
                <select
                  id="volunteer-select"
                  value={selectedVolunteerId}
                  onChange={(e) => setSelectedVolunteerId(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none text-slate-900"
                >
                  <option value="">-- Choose a Volunteer --</option>
                  {volunteers.filter((volunteer) => volunteer.isVerified && volunteer.isAvailable && volunteer.userId).map((vol) => (
                    <option key={vol.userId} value={vol.userId ?? ''}>
                      {vol.fullName} (Available)
                    </option>
                  ))}
                </select>
              ) : (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
                  No available volunteers found.
                </p>
              )}
            </div>

            {dispatchError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs font-medium">
                {dispatchError}
              </div>
            )}

            {dispatchSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-medium">
                {dispatchSuccess}
              </div>
            )}

            <div className="flex justify-end space-x-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleCloseDispatchModal}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDispatching}
                onClick={handleDispatch}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-sm disabled:opacity-50"
              >
                {isDispatching ? 'Dispatching...' : 'Confirm Dispatch'}
              </button>
            </div>
          </div>
        </div>
      )}
      <CaseTimelineModal request={timelineRequest} onClose={() => setTimelineRequest(null)} />
    </div>
  );
}