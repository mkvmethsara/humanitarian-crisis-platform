import { useEffect, useState } from 'react';
import axios from 'axios';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import axiosClient from '../api/axiosClient';
import type { AiDecisionAuditLog, HumanDecision } from './AiDecisionReviewControl';
import '../context/useTheme';

interface ReviewSummary {
  totalReviewed: number;
  approvedCount: number;
  modifiedCount: number;
  rejectedCount: number;
  aiAgreementRatePercent: number;
  overrideModificationRatePercent: number;
  rejectionRatePercent: number;
  deferredCount: number;
}

interface AuditLogResponse {
  auditLogs: AiDecisionAuditLog[];
  summary: ReviewSummary;
}

const decisions: HumanDecision[] = ['Pending', 'Approved', 'Modified', 'Rejected', 'Deferred'];

const decisionPillClass: Record<HumanDecision, string> = {
  Pending: 'pill-amber',
  Approved: 'pill-green',
  Modified: 'pill-blue',
  Rejected: 'pill-red',
  Deferred: 'pill-slate',
};

const formatDecisionValue = (log: AiDecisionAuditLog) =>
  log.finalDecisionValue ?? '—';

const formatShortId = (id: string) =>
  id.length > 10 ? `REQ-${id.slice(0, 8).toUpperCase()}` : `REQ-${id}`;

const severityDotColor = (value?: string | null) => {
  const normalized = value?.toLowerCase();
  if (normalized === 'critical') return 'bg-red-400';
  if (normalized === 'high') return 'bg-orange-400';
  if (normalized === 'medium') return 'bg-amber-400';
  if (normalized === 'low') return 'bg-teal-400';
  return null;
};

export default function AiGovernanceDashboard() {
  const [auditLogs, setAuditLogs] = useState<AiDecisionAuditLog[]>([]);
  const [summary, setSummary] = useState<ReviewSummary>({
    totalReviewed: 0,
    approvedCount: 0,
    modifiedCount: 0,
    rejectedCount: 0,
    aiAgreementRatePercent: 0,
    overrideModificationRatePercent: 0,
    rejectionRatePercent: 0,
    deferredCount: 0,
  });
  const [decisionFilter, setDecisionFilter] = useState<HumanDecision | 'All'>('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [dateValidationError, setDateValidationError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const fetchAuditLogs = async () => {
      try {
        if (startDate && endDate && startDate > endDate) {
          setDateValidationError('Start date must be on or before end date.');
          setIsLoading(false);
          return;
        }

        setDateValidationError(null);
        setIsLoading(true);
        setErrorMessage(null);
        const params: Record<string, string> = {};
        if (decisionFilter !== 'All') params.decision = decisionFilter;
        if (startDate) params.startDate = `${startDate}T00:00:00Z`;
        if (endDate) params.endDate = `${endDate}T23:59:59.999Z`;

        const response = await axiosClient.get<AuditLogResponse>('/AiDecisionAuditLogs', {
          params,
          signal: controller.signal,
        });
        setAuditLogs(response.data.auditLogs);
        setSummary(response.data.summary);
      } catch (error: unknown) {
        if (axios.isCancel(error)) return;
        console.error('Unable to load AI decision audit logs:', error);
        setErrorMessage('Unable to load AI governance data. Please try again.');
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    };

    void fetchAuditLogs();
    return () => controller.abort();
  }, [decisionFilter, startDate, endDate]);

  const hasActiveFilters = decisionFilter !== 'All' || Boolean(startDate) || Boolean(endDate);

  const metricCards = [
    {
      label: 'AI agreement rate',
      value: `${summary.aiAgreementRatePercent.toFixed(1)}%`,
      sub: `${summary.totalReviewed.toLocaleString()} total reviewed`,
      subClass: 'fg-teal',
      valueClass: 'tx-head',
      glow: 'bg-teal-400/15',
    },
    {
      label: 'Approved',
      value: summary.approvedCount.toLocaleString(),
      sub: 'Matched AI triage',
      subClass: 'fg-green',
      valueClass: 'tx-head',
      glow: 'bg-emerald-400/15',
    },
    {
      label: 'Modified',
      value: summary.modifiedCount.toLocaleString(),
      sub: `${summary.overrideModificationRatePercent.toFixed(1)}% override rate`,
      subClass: summary.modifiedCount > 0 ? 'fg-blue' : 'tx-muted',
      valueClass: 'tx-head',
      glow: 'bg-violet-400/15',
    },
    {
      label: 'Rejected',
      value: summary.rejectedCount.toLocaleString(),
      sub: `${summary.rejectionRatePercent.toFixed(1)}% rejection rate`,
      subClass: summary.rejectedCount > 0 ? 'fg-red' : 'tx-muted',
      valueClass: summary.rejectedCount > 0 ? 'fg-red' : 'tx-head',
      glow: 'bg-red-400/15',
    },
    {
      label: 'Deferred',
      value: summary.deferredCount.toLocaleString(),
      sub: 'Awaiting follow-up',
      subClass: summary.deferredCount > 0 ? 'fg-amber' : 'tx-muted',
      valueClass: 'tx-head',
      glow: 'bg-amber-400/15',
    },
  ];

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="ai-governance" />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Unified Top Header */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">AI governance</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="ha-card tx-body flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400/60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-teal-400" />
              </span>
              System connected
            </span>
            <HeaderActions />
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto px-8 py-7">
          <div className="mx-auto max-w-[1400px] space-y-6">
            {/* Page Title */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">AI governance &amp; review</h1>
                <p className="tx-muted mt-1 text-sm">
                  Review AI recommendations, record coordinator decisions, and inspect post-incident outcomes.
                </p>
              </div>
              <span className="ha-pill pill-teal inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium">
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {summary.totalReviewed.toLocaleString()} reviewed · {summary.aiAgreementRatePercent.toFixed(1)}% agreement
              </span>
            </div>

            {isLoading && (
              <div role="status" className="ha-card flex items-center gap-3 rounded-2xl px-5 py-3.5 text-sm tx-muted">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" aria-hidden="true" />
                Loading AI governance data...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-400">
                {errorMessage}
              </div>
            )}

            {/* Review Outcome KPIs */}
            <section aria-label="Review outcome metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {metricCards.map((metric) => (
                <div
                  key={metric.label}
                  className="ha-card ha-card-lift relative flex flex-col justify-between overflow-hidden rounded-3xl p-5"
                >
                  <div aria-hidden="true" className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl ${metric.glow}`} />
                  <p className="relative z-10 text-xs font-medium uppercase tracking-wider tx-muted">{metric.label}</p>
                  <p className={`relative z-10 mt-3 text-3xl font-semibold leading-none tracking-tight tabular-nums ${metric.valueClass}`}>
                    {metric.value}
                  </p>
                  <p className={`relative z-10 mt-3 text-xs font-medium ${metric.subClass}`}>{metric.sub}</p>
                </div>
              ))}
            </section>

            {/* Decision Audit Trail + Integrated Filters */}
            <section className="ha-card overflow-hidden rounded-3xl" aria-label="Decision audit trail">
              <div className="ha-bb space-y-4 px-6 py-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="tx-head text-[15px] font-semibold">Decision audit trail</h2>
                    <p className="tx-muted mt-0.5 text-xs">Original AI recommendations and final human-reviewed outcomes.</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                      {auditLogs.length.toLocaleString()} {auditLogs.length === 1 ? 'record' : 'records'}
                    </span>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setDecisionFilter('All');
                          setStartDate('');
                          setEndDate('');
                        }}
                        className="btn-ghost rounded-full px-3 py-1 text-xs font-medium transition-all duration-200"
                      >
                        Reset filters
                      </button>
                    )}
                  </div>
                </div>

                {/* Filter Bar */}
                <div className="flex flex-wrap items-end justify-between gap-3" aria-label="Audit log filters">
                  <div className="ha-tabs inline-flex flex-wrap gap-1 rounded-full p-1" role="group" aria-label="Decision outcome">
                    {(['All', ...decisions] as const).map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setDecisionFilter(option)}
                        aria-pressed={decisionFilter === option}
                        className={`ha-tab ${decisionFilter === option ? 'ha-tab-active' : ''} rounded-full px-3 py-1 text-xs font-medium transition-all duration-200`}
                      >
                        {option}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="tx-muted flex items-center gap-2 text-xs">
                      <span>From</span>
                      <input
                        type="date"
                        value={startDate}
                        onChange={(event) => setStartDate(event.target.value)}
                        className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium outline-none focus:border-[var(--primary)]"
                      />
                    </label>
                    <label className="tx-muted flex items-center gap-2 text-xs">
                      <span>Through</span>
                      <input
                        type="date"
                        value={endDate}
                        onChange={(event) => setEndDate(event.target.value)}
                        className="btn-ghost rounded-full px-3.5 py-1.5 text-xs font-medium outline-none focus:border-[var(--primary)]"
                      />
                    </label>
                  </div>
                </div>
                {dateValidationError && (
                  <div role="alert" className="ha-pill pill-red rounded-2xl px-4 py-3 text-xs font-medium">
                    {dateValidationError}
                  </div>
                )}
              </div>

              <div className="ops-scroll overflow-x-auto">
                <table className="w-full min-w-[920px] text-left text-sm">
                  <thead>
                    <tr className="ha-thead">
                      {['Request ID', 'AI Recommendation', 'Confidence', 'Human Decision', 'Final Value', 'Decided By', 'Decided At', 'Notes'].map((heading) => (
                        <th key={heading} scope="col" className="tx-muted px-5 py-3 text-[11px] font-medium uppercase tracking-wider">
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="ha-divide">
                    {auditLogs.map((log) => {
                      const confidencePercent = Math.max(0, Math.min(100, log.confidenceScore * 100));
                      const recDot = severityDotColor(log.aiRecommendation);
                      const finalVal = formatDecisionValue(log);
                      const finalDot = severityDotColor(log.finalDecisionValue);

                      return (
                        <tr key={log.id} className="ha-row transition-colors duration-150">
                          <td className="tx-muted whitespace-nowrap px-5 py-4 font-mono text-xs" title={log.assistanceRequestId}>
                            {formatShortId(log.assistanceRequestId)}
                          </td>
                          <td className="whitespace-nowrap px-5 py-4 text-sm font-medium tx-head">
                            <span className="inline-flex items-center gap-2">
                              {recDot && <span className={`h-1.5 w-1.5 rounded-full ${recDot}`} />}
                              {log.aiRecommendation}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-5 py-4">
                            <div className="flex items-center gap-2.5">
                              <span className="tx-strong text-xs font-medium tabular-nums">
                                {confidencePercent.toFixed(1)}%
                              </span>
                              <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[var(--surface-2)]" aria-hidden="true">
                                <div
                                  className="h-full rounded-full bg-teal-400"
                                  style={{ width: `${confidencePercent}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-5 py-4">
                            <span className={`ha-pill ${decisionPillClass[log.humanDecision]} inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium`}>
                              <span className="h-1.5 w-1.5 rounded-full bg-current" />
                              {log.humanDecision}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-5 py-4 text-sm font-medium tx-head">
                            <span className="inline-flex items-center gap-2">
                              {finalDot && <span className={`h-1.5 w-1.5 rounded-full ${finalDot}`} />}
                              {finalVal}
                            </span>
                          </td>
                          <td className="max-w-[200px] truncate px-5 py-4 text-xs tx-body" title={log.decidedBy ?? undefined}>
                            {log.decidedBy ?? '—'}
                          </td>
                          <td className="tx-muted whitespace-nowrap px-5 py-4 text-xs">
                            {log.decidedAt ? new Date(log.decidedAt).toLocaleString() : '—'}
                          </td>
                          <td className="tx-muted max-w-[220px] whitespace-normal px-5 py-4 text-xs">
                            {log.decisionNotes ?? '—'}
                          </td>
                        </tr>
                      );
                    })}
                    {!isLoading && !errorMessage && auditLogs.length === 0 && (
                      <tr>
                        <td colSpan={8} className="tx-muted px-6 py-12 text-center text-sm">
                          No AI decision audit logs found for these filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}