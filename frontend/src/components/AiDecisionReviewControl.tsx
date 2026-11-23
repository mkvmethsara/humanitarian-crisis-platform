import { useState } from 'react';
import axios from 'axios';
import axiosClient from '../api/axiosClient';
import '../context/useTheme';

export type HumanDecision = 'Pending' | 'Approved' | 'Modified' | 'Rejected' | 'Deferred';

export interface AiDecisionAuditLog {
  id: string;
  assistanceRequestId: string;
  aiRecommendation: string;
  confidenceScore: number;
  humanOverrideApplied: boolean;
  humanDecision: HumanDecision;
  finalDecisionValue: string | null;
  decisionNotes: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  createdAt: string;
}

interface AiDecisionReviewControlProps {
  auditLog: AiDecisionAuditLog;
  onReviewed: (updatedLog: AiDecisionAuditLog) => void;
}

const severityValues = ['Low', 'Medium', 'High', 'Critical'];

export default function AiDecisionReviewControl({
  auditLog,
  onReviewed,
}: AiDecisionReviewControlProps) {
  const [modifiedValue, setModifiedValue] = useState(
    severityValues.includes(auditLog.aiRecommendation) ? auditLog.aiRecommendation : 'Medium',
  );
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (auditLog.humanDecision !== 'Pending') {
    return null;
  }

  const submitDecision = async (decision: Exclude<HumanDecision, 'Pending'>) => {
    if (isSubmitting) return;
    if (decision === 'Modified' && !severityValues.includes(modifiedValue)) {
      setErrorMessage('Choose a valid severity before submitting a modification.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const response = await axiosClient.post<AiDecisionAuditLog>(
        `/ai-governance/decisions/${auditLog.id}/review`,
        {
          decision,
          modifiedValue: decision === 'Modified' ? modifiedValue : undefined,
          notes: notes.trim() || undefined,
        },
      );
      onReviewed(response.data);
    } catch (error: unknown) {
      console.error(`Unable to ${decision.toLowerCase()} AI recommendation:`, error);
      const responseData = axios.isAxiosError(error) ? error.response?.data : null;
      const responseMessage =
        typeof responseData === 'string'
          ? responseData
          : responseData && typeof responseData === 'object' && 'message' in responseData
            ? String(responseData.message)
            : null;
      setErrorMessage(responseMessage || 'Unable to save this AI decision review. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const buttonClass =
    'ha-pill rounded-md px-2.5 py-1.5 text-xs font-semibold transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div className="ha-card mt-2 space-y-2 rounded-lg p-3 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="ha-pill pill-amber rounded-full px-2.5 py-1 text-[11px] font-semibold">
          AI Suggested Pending Review
        </span>
        <span className="tx-muted text-xs">AI: {auditLog.aiRecommendation}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-[minmax(100px,0.65fr)_minmax(140px,1fr)]">
        <label className="tx-muted flex flex-col gap-1 text-xs">
          Modified severity
          <select
            value={modifiedValue}
            onChange={(event) => setModifiedValue(event.target.value)}
            disabled={isSubmitting}
            className="btn-ghost rounded-md px-2 py-1.5 text-xs"
          >
            {severityValues.map((severity) => (
              <option key={severity} value={severity}>{severity}</option>
            ))}
          </select>
        </label>
        <label className="tx-muted flex flex-col gap-1 text-xs">
          Review note (optional)
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={2000}
            disabled={isSubmitting}
            className="btn-ghost rounded-md px-2 py-1.5 text-xs"
            placeholder="Add context for the audit trail"
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={`${buttonClass} pill-green`} disabled={isSubmitting} onClick={() => void submitDecision('Approved')}>Approve</button>
        <button type="button" className={`${buttonClass} pill-blue`} disabled={isSubmitting} onClick={() => void submitDecision('Modified')}>Modify</button>
        <button type="button" className={`${buttonClass} pill-red`} disabled={isSubmitting} onClick={() => void submitDecision('Rejected')}>Reject</button>
        <button type="button" className={`${buttonClass} pill-slate`} disabled={isSubmitting} onClick={() => void submitDecision('Deferred')}>Defer</button>
      </div>
      {errorMessage && <p role="alert" className="text-xs text-red-600">{errorMessage}</p>}
    </div>
  );
}
