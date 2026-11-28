import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import SeverityBar from './SeverityBar';
import StatPanel from './StatPanel';
import { useSignalR } from '../hooks/useSignalR';
import { countUnresolvedCriticalRequests } from '../utils/requestStatus';
import AiDecisionReviewControl, { type AiDecisionAuditLog } from './AiDecisionReviewControl';
import AiRationalePopover from './AiRationalePopover';
import CaseTimelineModal, { type CaseTimelineRequest } from './CaseTimelineModal';
import '../context/useTheme';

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

type CaseQuickFilter = 'all' | 'open' | 'overdue' | 'escalated' | 'unresolved';

const normalizeSeverity = (severity: number | string): number => {
  if (typeof severity === 'number') return severity;
  const severityLevels: Record<string, number> = { low: 0, medium: 1, high: 2, critical: 3 };
  return severityLevels[severity.toLowerCase()] ?? 0;
};

const normalizeStatus = (status: number | string) =>
  typeof status === 'number'
    ? ['Pending', 'Verified', 'Assigned', 'Resolved', 'Closed', 'Acknowledged', 'EnRoute'][status] ?? 'Pending'
    : status;

const isTerminalRequest = (request: AssistanceRequest) =>
  ['resolved', 'closed'].includes(normalizeStatus(request.status).trim().toLowerCase());

const OVERDUE_THRESHOLD_MS = 2 * 60 * 60 * 1000;

export default function CoordinatorDashboard() {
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
  const [volunteerLoadError, setVolunteerLoadError] = useState<string | null>(null);

  const [selectedRequest, setSelectedRequest] = useState<AssistanceRequest | null>(null);
  const [timelineRequest, setTimelineRequest] = useState<CaseTimelineRequest | null>(null);
  const [selectedVolunteerId, setSelectedVolunteerId] = useState<string>('');
  const [isDispatching, setIsDispatching] = useState(false);
  const [dispatchSuccess, setDispatchSuccess] = useState<string | null>(null);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [briefing, setBriefing] = useState<CrisisBriefing | null>(null);
  const [isBriefingLoading, setIsBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);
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

    setVolunteerLoadError(null);
    try {
      const volunteersRequest = axiosClient.get<Volunteer[]>('/volunteers', { signal })
        .then((response) => {
          setVolunteerLoadError(null);
          return response;
        })
        .catch((error: unknown) => {
          if (axios.isCancel(error)) {
            throw error;
          }
          console.error('Unable to load volunteers:', error);
          setVolunteerLoadError('Volunteer availability could not be loaded. Other operations data is still available.');
          return { data: [] as Volunteer[] };
        });
      const [requestsRes, volunteersRes, summaryRes, auditLogsRes] = await Promise.all([
        axiosClient.get<AssistanceRequest[]>('/assistancerequests', { signal }),
        volunteersRequest,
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
    if (isTerminalRequest(request)) {
      return;
    }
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
    const currentRequest = requests.find((request) => request.id === selectedRequest.id);
    if (!currentRequest || isTerminalRequest(currentRequest)) {
      setDispatchError('Resolved or closed requests cannot be dispatched.');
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

  const activeRequests = requests.filter((request) => !isTerminalRequest(request));
  const criticalRequestsCount = countUnresolvedCriticalRequests(activeRequests);
  const warningRequestsCount = activeRequests.filter((request) => normalizeSeverity(request.severity) === 2).length;
  const stableRequestsCount = Math.max(0, activeRequests.length - criticalRequestsCount - warningRequestsCount);
  const hasCritical = criticalRequestsCount > 0;

  const isUnresolved = (request: AssistanceRequest) => !isTerminalRequest(request);

  const now = Date.now();
  const isOverdue = (request: AssistanceRequest) =>
    isUnresolved(request) &&
    Boolean(request.createdAt) &&
    now - new Date(request.createdAt!).getTime() > OVERDUE_THRESHOLD_MS;

  const filterTabs: Array<{ key: CaseQuickFilter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: requests.length },
    { key: 'open', label: 'Open', count: requests.filter(isUnresolved).length },
    { key: 'overdue', label: 'Overdue', count: requests.filter(isOverdue).length },
    { key: 'escalated', label: 'Escalated', count: requests.filter((r) => Boolean(r.isEscalated)).length },
    { key: 'unresolved', label: 'Unresolved', count: requests.filter(isUnresolved).length },
  ];

  const filteredRequests = requests.filter((request) => {
    if (caseFilter === 'open' || caseFilter === 'unresolved') return isUnresolved(request);
    if (caseFilter === 'escalated') return Boolean(request.isEscalated);
    if (caseFilter === 'overdue') return isOverdue(request);
    return true;
  });

  const sortedRequests = sortByPriority
    ? [...filteredRequests].sort((a, b) => (b.priorityScore ?? 0) - (a.priorityScore ?? 0))
    : filteredRequests;

  const availableVerifiedVolunteers = volunteers.filter(
    (volunteer) => volunteer.isVerified && volunteer.isAvailable && volunteer.userId,
  );

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="operations" criticalRequestsCount={criticalRequestsCount} />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top bar — matches Overview */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Operations summary</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="ha-card tx-body flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs">
              <span className="relative flex h-2 w-2">
                {connection && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400/60" />
                )}
                <span className={`relative inline-flex h-2 w-2 rounded-full ${connection ? 'bg-teal-400' : 'bg-slate-400'}`} />
              </span>
              {connection ? 'Live feed connected' : 'System connected'}
            </span>
            <HeaderActions />
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto px-8 py-7">
          <div className="mx-auto max-w-[1400px] space-y-6">
            {/* Page Title */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Operations summary</h1>
                <p className="tx-muted mt-1 text-sm">
                  Concise view of active response requests, volunteer workload, and stock levels.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {hasCritical && !isLoading && !errorMessage && (
                  <span
                    role="status"
                    className="ha-pill pill-red inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium"
                  >
                    <span className="h-2 w-2 animate-pulse rounded-full bg-red-400" />
                    {criticalRequestsCount} critical active
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void generateBriefing()}
                  disabled={isBriefingLoading}
                  className="btn-teal inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 3 5 13h6l-1 8 8-10h-6l1-8Z" />
                  </svg>
                  {isBriefingLoading ? 'Generating briefing...' : 'Generate AI Briefing'}
                </button>
              </div>
            </div>

            {briefingError && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-700 dark:text-red-400">
                {briefingError}
              </div>
            )}

            {briefing && (
              <section className="ha-card rounded-3xl p-6" aria-live="polite">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="tx-head text-[15px] font-semibold">AI Executive Crisis Briefing</h2>
                      <span className="ha-pill pill-teal rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                        {briefing.source === 'fallback' ? 'Deterministic' : 'Gemini'}
                      </span>
                    </div>
                    <p className="tx-muted mt-1 text-xs">
                      Generated {new Date(briefing.timestamp).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(
                        `${briefing.executiveSummary}\n\nKey Risks:\n${briefing.keyRisks.map((item) => `- ${item}`).join('\n')}\n\nPriority Actions:\n${briefing.priorityActions.map((item) => `- ${item}`).join('\n')}\n\nResource Bottlenecks:\n${briefing.resourceBottlenecks.map((item) => `- ${item}`).join('\n')}`,
                      )}
                      className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200"
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => void generateBriefing()}
                      className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200"
                    >
                      Refresh
                    </button>
                  </div>
                </div>
                <p className="tx-body mt-4 text-sm leading-relaxed">{briefing.executiveSummary}</p>
                <div className="mt-5 grid gap-3.5 md:grid-cols-3">
                  {[
                    ['Key Risks', briefing.keyRisks],
                    ['Priority Actions', briefing.priorityActions],
                    ['Resource Bottlenecks', briefing.resourceBottlenecks],
                  ].map(([title, items]) => (
                    <div key={String(title)} className="ha-subcard rounded-2xl p-4">
                      <h3 className="tx-head text-xs font-semibold uppercase tracking-wider">{title}</h3>
                      <ul className="tx-muted mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed">
                        {(items as string[]).map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {isLoading && (
              <div role="status" className="ha-card tx-muted rounded-2xl px-5 py-3.5 text-sm">
                Loading assistance requests...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-700 dark:text-red-400">
                {errorMessage}
              </div>
            )}

            {!isLoading && !errorMessage && (
              <>
                {volunteerLoadError && (
                  <div role="alert" className="rounded-2xl border border-amber-500/25 bg-amber-500/10 px-5 py-3.5 text-sm text-amber-800 dark:text-amber-300">
                    {volunteerLoadError}
                  </div>
                )}
                {/* Top Metrics */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <StatPanel label="Total requests" tone="teal" value={requests.length}>
                    <SeverityBar
                      critical={criticalRequestsCount}
                      warning={warningRequestsCount}
                      stable={stableRequestsCount}
                    />
                  </StatPanel>
                  <StatPanel
                    label="Critical requests"
                    tone="red"
                    value={criticalRequestsCount}
                    pulse={hasCritical}
                  >
                    <p className="tx-muted text-xs">
                      {hasCritical ? 'Immediate dispatch required' : 'All clear — no critical incidents'}
                    </p>
                  </StatPanel>
                  <StatPanel label="Mapped incidents" tone="teal" value={requests.length}>
                    <p className="tx-muted text-xs">
                      <span className="fg-amber font-medium">{warningRequestsCount}</span> elevated
                      <span className="tx-faint mx-2">·</span>
                      <span className="fg-teal font-medium">{stableRequestsCount}</span> stable
                    </p>
                  </StatPanel>
                </div>

                {/* Volunteer Workload + Resource Shortages */}
                {operationalSummary && (
                  <div className="grid gap-6 lg:grid-cols-2">
                    <section className="ha-card rounded-3xl p-6" aria-labelledby="volunteer-workload-heading">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h2 id="volunteer-workload-heading" className="tx-head text-[15px] font-semibold">
                            Volunteer workload
                          </h2>
                          <p className="tx-muted mt-0.5 text-xs">Active and completed assignments by volunteer</p>
                        </div>
                        <Link to="/volunteers" className="ha-link text-xs font-medium transition-colors">
                          View volunteers →
                        </Link>
                      </div>
                      <div className="mt-4 space-y-2.5">
                        {operationalSummary.volunteerWorkloads.length === 0 ? (
                          <div className="ha-subcard tx-muted rounded-2xl px-4 py-4 text-xs">
                            No volunteer workload data available.
                          </div>
                        ) : (
                          operationalSummary.volunteerWorkloads.slice(0, 5).map((volunteer) => (
                            <div key={volunteer.volunteerId} className="ha-subcard flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
                              <div className="min-w-0">
                                <p className="tx-head truncate text-sm font-medium">{volunteer.fullName}</p>
                                <p className="tx-muted mt-0.5 text-xs">
                                  {volunteer.activeAssignmentCount} active · {volunteer.completedAssignmentCount} completed
                                </p>
                              </div>
                              <span className={`ha-pill inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${volunteer.isAvailable ? 'pill-green' : 'pill-amber'}`}>
                                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                                {volunteer.isAvailable ? 'Available' : 'Unavailable'}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </section>

                    <section className="ha-card rounded-3xl p-6" aria-labelledby="resource-shortages-heading">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h2 id="resource-shortages-heading" className="tx-head text-[15px] font-semibold">
                            Resource shortages
                          </h2>
                          <p className="tx-muted mt-0.5 text-xs">Items at or below their available-stock threshold</p>
                        </div>
                        <Link to="/inventory" className="ha-link text-xs font-medium transition-colors">
                          Open inventory →
                        </Link>
                      </div>
                      <div className="mt-4 space-y-2.5">
                        {operationalSummary.resourceShortages.length === 0 ? (
                          <div className="ha-subcard flex items-center justify-between gap-3 rounded-2xl px-4 py-4">
                            <p className="tx-muted text-xs">No inventory shortages reported.</p>
                            <span className="ha-pill pill-teal inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                              <span className="h-1.5 w-1.5 rounded-full bg-current" />
                              Stocked
                            </span>
                          </div>
                        ) : (
                          operationalSummary.resourceShortages.slice(0, 5).map((item) => (
                            <div key={item.id} className="ha-subcard flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
                              <div className="min-w-0">
                                <p className="tx-head truncate text-sm font-medium">{item.name}</p>
                                <p className="tx-muted mt-0.5 truncate text-xs">{item.category} · {item.location}</p>
                              </div>
                              <span className="ha-pill pill-red shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium">
                                {item.availableQuantity} / {item.minimumThreshold} {item.unit}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </section>
                  </div>
                )}

                {/* Active Emergency Requests Table */}
                <section className="ha-card overflow-hidden rounded-3xl">
                  <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
                    <div className="flex flex-wrap items-center gap-4">
                      <h2 className="tx-head text-[15px] font-semibold">Active emergency requests</h2>
                      <div className="ha-tabs flex flex-wrap gap-1 rounded-full p-1" role="group" aria-label="Case quick filters">
                        {filterTabs.map((tab) => (
                          <button
                            key={tab.key}
                            type="button"
                            onClick={() => setCaseFilter(tab.key)}
                            className={`ha-tab ${caseFilter === tab.key ? 'ha-tab-active' : ''} flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-all duration-200`}
                          >
                            {tab.label}
                            <span className="ha-tab-count rounded-full px-1.5 text-[10px]">{tab.count}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="tx-muted flex items-center gap-2 text-xs">
                      <span>Sort</span>
                      <select
                        value={sortByPriority ? 'priority' : 'default'}
                        onChange={(event) => setSortByPriority(event.target.value === 'priority')}
                        className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium outline-none focus:border-[var(--primary)]"
                      >
                        <option value="default">Default</option>
                        <option value="priority">Highest priority score</option>
                      </select>
                    </label>
                  </div>

                  <div className="ops-scroll ha-bt overflow-x-auto">
                    <table className="w-full min-w-[960px] text-left">
                      <thead>
                        <tr className="ha-thead">
                          <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">ID</th>
                          <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Title</th>
                          <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Crisis Type</th>
                          <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Severity</th>
                          <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Priority</th>
                          <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Volunteer</th>
                          <th className="tx-muted px-6 py-3 text-right text-[11px] font-medium uppercase tracking-wider">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="ha-divide">
                        {sortedRequests.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="tx-muted px-6 py-10 text-center text-sm">
                              No requests match this filter.
                            </td>
                          </tr>
                        ) : (
                          sortedRequests.map((req) => {
                            const pendingAiLog = pendingAiLogByRequest.get(req.id);
                            const severityLevel = normalizeSeverity(req.severity);
                            return (
                              <tr key={req.id} className="ha-row transition-colors duration-150">
                                <td className="tx-muted max-w-[110px] truncate px-6 py-4 font-mono text-xs" title={req.id}>
                                  #{req.id}
                                </td>
                                <td className="px-6 py-4">
                                  <div className="tx-head text-sm font-medium">{req.title}</div>
                                  {(req.isEscalated || isOverdue(req) || req.mergedIntoRequestId) && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5" aria-label="Request status badges">
                                      {req.isEscalated && (
                                        <span
                                          title={req.escalationReason ?? 'Escalated case'}
                                          className="ha-pill pill-red inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium"
                                        >
                                          Escalated
                                        </span>
                                      )}
                                      {isOverdue(req) && (
                                        <span className="ha-pill pill-amber inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium">
                                          Overdue
                                        </span>
                                      )}
                                      {req.mergedIntoRequestId && (
                                        <span
                                          title={`Target request ID: ${req.mergedIntoRequestId}`}
                                          className="ha-pill pill-violet inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium"
                                        >
                                          Merged
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </td>
                                <td className="tx-body px-6 py-4 text-sm">{req.crisisType}</td>
                                <td className="px-6 py-4">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className={`ha-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                                      severityLevel === 3 ? 'pill-red' :
                                      severityLevel === 2 ? 'pill-orange' :
                                      'pill-teal'
                                    }`}>
                                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                                      {severityLevel === 3 ? 'Critical' : severityLevel === 2 ? 'High' : 'Normal'}
                                    </span>
                                    <AiRationalePopover
                                      recommendation={req.aiRecommendation ?? pendingAiLog?.aiRecommendation}
                                      confidence={req.aiConfidence ?? pendingAiLog?.confidenceScore}
                                      rationale={req.aiRationale}
                                    />
                                  </div>
                                  {pendingAiLog && (
                                    <div className="mt-1.5">
                                      <AiDecisionReviewControl
                                        auditLog={pendingAiLog}
                                        onReviewed={handleAiDecisionReviewed}
                                      />
                                    </div>
                                  )}
                                </td>
                                <td className="px-6 py-4">
                                  <div className="flex flex-col items-start gap-1">
                                    <span className="tx-strong text-xs font-medium tabular-nums">
                                      {req.priorityScore ?? 0} <span className="tx-faint">/ 100</span>
                                    </span>
                                    {req.isSuspicious && (
                                      <span
                                        title={req.anomalyReason ?? 'Coordinator review required'}
                                        className="ha-pill pill-red rounded-full px-2 py-0.5 text-[10px] font-medium"
                                      >
                                        Review required
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-6 py-4">
                                  {req.volunteerId ? (
                                    <span className="ha-pill pill-green inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                                      Assigned
                                    </span>
                                  ) : (
                                    <span className="tx-muted text-xs">Unassigned</span>
                                  )}
                                </td>
                                <td className="px-6 py-4 text-right">
                                  <div className="flex flex-wrap justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setTimelineRequest({ id: req.id, title: req.title })}
                                      className="btn-ghost rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200"
                                    >
                                      Timeline
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCaseActionError(null);
                                        setEscalationReason(req.escalationReason ?? '');
                                        setEscalateRequest(req);
                                      }}
                                      className="btn-red rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200"
                                    >
                                      Escalate
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isTerminalRequest(req)}
                                      onClick={() => {
                                        setCaseActionError(null);
                                        setMergeTargetId('');
                                        setMergeRequest(req);
                                      }}
                                      className="ha-pill pill-violet rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 hover:brightness-110 disabled:opacity-40"
                                    >
                                      Merge
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isTerminalRequest(req)}
                                      onClick={() => handleOpenDispatchModal(req)}
                                      className="btn-teal rounded-full px-3.5 py-1 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40"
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
                </section>
              </>
            )}
          </div>
        </div>
      </main>

      {/* Escalate Case Modal */}
      {escalateRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="ha-card w-full max-w-md space-y-4 rounded-3xl p-6">
            <div>
              <h3 className="tx-head text-lg font-semibold">Escalate case</h3>
              <p className="tx-muted mt-1 text-sm">{escalateRequest.title}</p>
            </div>
            <textarea
              value={escalationReason}
              onChange={(event) => setEscalationReason(event.target.value)}
              placeholder="Reason for escalation"
              className="min-h-24 w-full rounded-2xl border border-[var(--line-btn)] bg-[var(--surface-2)] p-3.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none focus:border-[var(--primary)]"
            />
            {caseActionError && <p className="fg-red text-xs font-medium">{caseActionError}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEscalateRequest(null)}
                className="btn-ghost rounded-full px-4 py-2 text-xs font-medium transition-all duration-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleEscalate()}
                className="btn-red rounded-full px-4 py-2 text-xs font-medium transition-all duration-200"
              >
                Confirm escalation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Merge Case Modal */}
      {mergeRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="ha-card w-full max-w-md space-y-4 rounded-3xl p-6">
            <div>
              <h3 className="tx-head text-lg font-semibold">Merge case</h3>
              <p className="tx-muted mt-1 text-sm">
                Merge <strong className="tx-head font-medium">{mergeRequest.title}</strong> into an active request.
              </p>
            </div>
            <select
              value={mergeTargetId}
              onChange={(event) => setMergeTargetId(event.target.value)}
              className="w-full rounded-full border border-[var(--line-btn)] bg-[var(--surface-2)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)]"
            >
              <option value="">Select active target request</option>
              {requests
                .filter((request) =>
                  request.id !== mergeRequest.id &&
                  !['Resolved', 'Closed'].includes(normalizeStatus(request.status)))
                .map((request) => (
                  <option key={request.id} value={request.id}>
                    #{request.id.slice(0, 8)} - {request.title}
                  </option>
                ))}
            </select>
            {caseActionError && <p className="fg-red text-xs font-medium">{caseActionError}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setMergeRequest(null)}
                className="btn-ghost rounded-full px-4 py-2 text-xs font-medium transition-all duration-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleMerge()}
                className="btn-teal rounded-full px-4 py-2 text-xs font-medium transition-all duration-200"
              >
                Merge case
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dispatch Volunteer Modal */}
      {selectedRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="ha-card w-full max-w-md space-y-4 rounded-3xl p-6">
            <div className="ha-bb flex items-center justify-between pb-3">
              <h3 className="tx-head text-lg font-semibold">Dispatch volunteer</h3>
              <button
                type="button"
                onClick={handleCloseDispatchModal}
                className="tx-muted hover:text-[var(--tx-head)] text-sm font-medium transition-colors"
                aria-label="Close dispatch modal"
              >
                ✕
              </button>
            </div>

            <div className="ha-subcard space-y-1.5 rounded-2xl p-4 text-xs tx-body">
              <p><span className="tx-muted">Request ID:</span> <span className="tx-head font-mono">#{selectedRequest.id}</span></p>
              <p><span className="tx-muted">Title:</span> <span className="tx-head font-medium">{selectedRequest.title}</span></p>
              <p><span className="tx-muted">Description:</span> {selectedRequest.description}</p>
            </div>

            <div className="space-y-2">
              <label htmlFor="volunteer-select" className="tx-strong block text-xs font-medium">
                Select available volunteer
              </label>
              {availableVerifiedVolunteers.length > 0 ? (
                <select
                  id="volunteer-select"
                  value={selectedVolunteerId}
                  onChange={(e) => setSelectedVolunteerId(e.target.value)}
                  className="w-full rounded-full border border-[var(--line-btn)] bg-[var(--surface-2)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)]"
                >
                  <option value="">-- Choose a volunteer --</option>
                  {availableVerifiedVolunteers.map((vol) => (
                    <option key={vol.userId} value={vol.userId ?? ''}>
                      {vol.fullName} (Available)
                    </option>
                  ))}
                </select>
              ) : (
                <p className="ha-pill pill-amber rounded-2xl p-3 text-xs font-medium">
                  No available volunteers found.
                </p>
              )}
            </div>

            {dispatchError && (
              <div className="ha-pill pill-red rounded-2xl p-3 text-xs font-medium">
                {dispatchError}
              </div>
            )}

            {dispatchSuccess && (
              <div className="ha-pill pill-green rounded-2xl p-3 text-xs font-medium">
                {dispatchSuccess}
              </div>
            )}

            <div className="ha-bt flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={handleCloseDispatchModal}
                className="btn-ghost rounded-full px-4 py-2 text-xs font-medium transition-all duration-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDispatching || isTerminalRequest(selectedRequest)}
                onClick={handleDispatch}
                className="btn-teal rounded-full px-5 py-2 text-xs font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isDispatching ? 'Dispatching...' : 'Confirm dispatch'}
              </button>
            </div>
          </div>
        </div>
      )}

      <CaseTimelineModal request={timelineRequest} onClose={() => setTimelineRequest(null)} />
    </div>
  );
}