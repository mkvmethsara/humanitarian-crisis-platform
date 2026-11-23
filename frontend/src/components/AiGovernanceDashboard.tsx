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

  useEffect(() => {
    const controller = new AbortController();
    const fetchAuditLogs = async () => {
      try {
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

  const metricCards = [
    { label: 'AI Accuracy / Agreement Rate', value: `${summary.aiAgreementRatePercent.toFixed(1)}%`, tone: 'tile-blue' },
    { label: 'Approved', value: summary.approvedCount.toLocaleString(), tone: 'tile-green' },
    { label: 'Modified', value: summary.modifiedCount.toLocaleString(), tone: 'tile-violet' },
    { label: 'Rejected', value: summary.rejectedCount.toLocaleString(), tone: 'tile-red' },
    { label: 'Deferred', value: summary.deferredCount.toLocaleString(), tone: 'tile-amber' },
  ];

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="ai-governance" />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8 backdrop-blur">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">AI Governance</span>
          </div>
          <div className="flex items-center gap-3"><HeaderActions /></div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto p-8">
          <div className="mx-auto max-w-[1500px] space-y-6">
            <div>
              <h1 className="tx-head text-[26px] font-semibold tracking-tight">AI Governance &amp; Post-Incident Review</h1>
              <p className="tx-muted mt-1 text-sm">
                Review AI recommendations, record coordinator decisions, and inspect decision outcomes.
              </p>
            </div>

            {isLoading && (
              <div role="status" className="ha-card tx-muted rounded-xl px-4 py-3 text-sm">Loading AI governance data...</div>
            )}
            {errorMessage && (
              <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600">
                {errorMessage}
              </div>
            )}

            <section aria-label="Review outcome metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {metricCards.map((metric) => (
                <div key={metric.label} className="ha-card rounded-2xl p-5">
                  <span className={`${metric.tone} inline-flex rounded-lg px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide`}>
                    Review metric
                  </span>
                  <p className="tx-muted mt-4 text-xs uppercase tracking-wide">{metric.label}</p>
                  <p className="tx-head mt-1 text-[25px] font-semibold tracking-tight tabular-nums">{metric.value}</p>
                </div>
              ))}
            </section>

            <section className="ha-card rounded-2xl p-4" aria-label="Audit log filters">
              <div className="flex flex-wrap items-end gap-3">
                <label className="tx-muted flex flex-col gap-1 text-xs">
                  Decision outcome
                  <select
                    value={decisionFilter}
                    onChange={(event) => setDecisionFilter(event.target.value as HumanDecision | 'All')}
                    className="btn-ghost min-w-44 rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="All">All outcomes</option>
                    {decisions.map((decision) => <option key={decision} value={decision}>{decision}</option>)}
                  </select>
                </label>
                <label className="tx-muted flex flex-col gap-1 text-xs">
                  From
                  <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="btn-ghost rounded-lg px-3 py-2 text-sm" />
                </label>
                <label className="tx-muted flex flex-col gap-1 text-xs">
                  Through
                  <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="btn-ghost rounded-lg px-3 py-2 text-sm" />
                </label>
                <p className="tx-muted ml-auto text-xs">
                  {summary.totalReviewed.toLocaleString()} reviewed · {summary.overrideModificationRatePercent.toFixed(1)}% modified · {summary.rejectionRatePercent.toFixed(1)}% rejected
                </p>
              </div>
            </section>

            <section className="ha-card overflow-hidden rounded-2xl">
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <div>
                  <h2 className="tx-head text-[15px] font-semibold">Decision audit trail</h2>
                  <p className="tx-muted mt-1 text-xs">Original AI recommendations and final human-reviewed outcomes.</p>
                </div>
                <span className="ha-card tx-muted rounded-full px-3 py-1 text-xs">
                  {auditLogs.length.toLocaleString()} {auditLogs.length === 1 ? 'record' : 'records'}
                </span>
              </div>

              <div className="ops-scroll ha-bt overflow-x-auto">
                <table className="w-full min-w-[1250px] text-left">
                  <thead>
                    <tr className="ha-thead ha-bb">
                      {['Request ID', 'Original AI Recommendation', 'Confidence', 'Human Decision', 'Final Value', 'Decided By', 'Decided At', 'Notes'].map((heading) => (
                        <th key={heading} scope="col" className="tx-muted px-5 py-3 text-xs font-medium">{heading}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="ha-divide">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="ha-row transition">
                        <td className="tx-head px-5 py-4 font-mono text-xs">{log.assistanceRequestId}</td>
                        <td className="tx-head px-5 py-4 text-sm font-medium">{log.aiRecommendation}</td>
                        <td className="tx-body px-5 py-4 text-sm tabular-nums">{(log.confidenceScore * 100).toFixed(1)}%</td>
                        <td className="px-5 py-4">
                          <span className={`ha-pill ${decisionPillClass[log.humanDecision]} inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium`}>
                            {log.humanDecision}
                          </span>
                        </td>
                        <td className="tx-head px-5 py-4 text-sm">{formatDecisionValue(log)}</td>
                        <td className="tx-body px-5 py-4 text-sm">{log.decidedBy ?? '—'}</td>
                        <td className="tx-muted whitespace-nowrap px-5 py-4 text-sm">
                          {log.decidedAt ? new Date(log.decidedAt).toLocaleString() : '—'}
                        </td>
                        <td className="tx-body max-w-xs whitespace-normal px-5 py-4 text-sm">{log.decisionNotes ?? '—'}</td>
                      </tr>
                    ))}
                    {!isLoading && !errorMessage && auditLogs.length === 0 && (
                      <tr>
                        <td colSpan={8} className="tx-muted px-6 py-12 text-center text-sm">No AI decision audit logs found for these filters.</td>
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
