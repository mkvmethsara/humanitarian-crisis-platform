import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import Sidebar from './Sidebar';
import ThemeToggle from './ThemeToggle';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import '../context/useTheme';

interface AiDecisionAuditLog {
  id: string;
  assistanceRequestId: string;
  aiRecommendation: string;
  confidenceScore: number;
  humanOverrideApplied: boolean;
  createdAt: string;
}

const metrics = [
  {
    label: 'Total audit logs',
    tile: 'tile-blue',
    icon: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  },
  {
    label: 'Average confidence',
    tile: 'tile-violet',
    icon: <path d="M12 3v3m0 12v3m9-9h-3M6 12H3m15.36-6.36-2.12 2.12M7.76 16.24l-2.12 2.12m12.72 0-2.12-2.12M7.76 7.76 5.64 5.64M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />,
  },
  {
    label: 'Human overrides',
    tile: 'tile-amber',
    icon: <path d="M12 9v3m0 4h.01m-6.94 4h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4c-.77-1.33-2.69-1.33-3.46 0L3.34 17c-.77 1.33.19 3 1.72 3Z" />,
  },
];

export default function AiGovernanceDashboard() {
  const { userEmail } = useAuth();
  const [auditLogs, setAuditLogs] = useState<AiDecisionAuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    const fetchAuditLogs = async () => {
      try {
        setIsLoading(true);
        setErrorMessage(null);
        const response = await axiosClient.get<AiDecisionAuditLog[]>('/AiDecisionAuditLogs', {
          signal: controller.signal,
        });
        setAuditLogs(response.data);
      } catch (error: unknown) {
        if (axios.isCancel(error)) {
          return;
        }

        console.error('Unable to load AI decision audit logs:', error);
        setErrorMessage('Unable to load AI governance data. Please try again.');
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    void fetchAuditLogs();
    return () => controller.abort();
  }, []);

  const averageConfidence = useMemo(
    () =>
      auditLogs.length === 0
        ? 0
        : auditLogs.reduce((total, log) => total + log.confidenceScore, 0) / auditLogs.length,
    [auditLogs],
  );
  const overrideCount = auditLogs.filter((log) => log.humanOverrideApplied).length;

  const metricValues = [
    auditLogs.length.toLocaleString(),
    `${(averageConfidence * 100).toFixed(1)}%`,
    overrideCount.toLocaleString(),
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
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <span className="ha-avatar flex h-9 w-9 items-center justify-center rounded-full text-xs font-medium">
              {userEmail?.slice(0, 2).toUpperCase() || 'U'}
            </span>
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto p-8">
          <div className="mx-auto max-w-[1400px] space-y-6">
            <div>
              <h1 className="tx-head text-[26px] font-semibold tracking-tight">AI Governance &amp; Audit Logs</h1>
              <p className="tx-muted mt-1 text-sm">
                Review AI recommendations, confidence levels, and human oversight across decisions.
              </p>
            </div>

            {isLoading && (
              <div role="status" className="ha-card tx-muted rounded-xl px-4 py-3 text-sm">
                Loading AI governance data...
              </div>
            )}
            {errorMessage && (
              <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600">
                {errorMessage}
              </div>
            )}

            <section aria-label="Audit log summary" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {metrics.map((metric, index) => (
                <div key={metric.label} className="ha-card flex items-center gap-4 rounded-2xl p-5">
                  <span className={`${metric.tile} flex h-11 w-11 shrink-0 items-center justify-center rounded-xl`}>
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {metric.icon}
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="tx-muted truncate text-xs uppercase tracking-wide">{metric.label}</p>
                    <p className="tx-head mt-0.5 text-[22px] font-semibold tracking-tight tabular-nums">
                      {metricValues[index]}
                    </p>
                  </div>
                </div>
              ))}
            </section>

            <section className="ha-card overflow-hidden rounded-2xl">
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <div>
                  <h2 className="tx-head text-[15px] font-semibold">Decision audit trail</h2>
                  <p className="tx-muted mt-1 text-xs">Most recent AI decisions appear first.</p>
                </div>
                <span className="ha-card tx-muted rounded-full px-3 py-1 text-xs">
                  {auditLogs.length.toLocaleString()} {auditLogs.length === 1 ? 'record' : 'records'}
                </span>
              </div>

              <div className="ops-scroll ha-bt overflow-x-auto">
                <table className="w-full min-w-[900px] text-left">
                  <thead>
                    <tr className="ha-thead ha-bb">
                      {['Request ID', 'AI recommendation', 'Confidence', 'Human oversight', 'Created'].map((heading) => (
                        <th key={heading} scope="col" className="tx-muted px-6 py-3 text-xs font-medium">
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="ha-divide">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="ha-row transition">
                        <td className="tx-head px-6 py-4 font-mono text-xs">{log.assistanceRequestId}</td>
                        <td className="tx-head px-6 py-4 text-sm font-medium">{log.aiRecommendation}</td>
                        <td className="tx-body px-6 py-4 text-sm tabular-nums">
                          {(log.confidenceScore * 100).toFixed(1)}%
                        </td>
                        <td className="px-6 py-4">
                          <span className={`ha-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${log.humanOverrideApplied ? 'pill-amber' : 'pill-green'}`}>
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                            {log.humanOverrideApplied ? 'Human overridden' : 'AI classified'}
                          </span>
                        </td>
                        <td className="tx-muted whitespace-nowrap px-6 py-4 text-sm">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                    {!isLoading && !errorMessage && auditLogs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="tx-muted px-6 py-12 text-center text-sm">
                          No AI decision audit logs found.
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
