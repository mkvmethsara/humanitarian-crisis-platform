import { useEffect, useState } from 'react';
import axios from 'axios';
import axiosClient from '../api/axiosClient';

export interface CaseTimelineRequest {
  id: string;
  title: string;
}

interface TimelineEvent {
  timestamp: string;
  eventType: string;
  summary: string;
  details: string | null;
  actorEmail: string | null;
  confidence: number | null;
  rationale: string | null;
}

interface CaseTimelineModalProps {
  request: CaseTimelineRequest | null;
  onClose: () => void;
}

export default function CaseTimelineModal({ request, onClose }: CaseTimelineModalProps) {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!request) return undefined;

    const controller = new AbortController();
    setEvents([]);
    setIsLoading(true);
    setErrorMessage(null);

    axiosClient.get<TimelineEvent[]>(`/assistancerequests/${request.id}/timeline`, {
      signal: controller.signal,
    }).then((response) => {
      setEvents(response.data);
    }).catch((error: unknown) => {
      if (axios.isCancel(error)) return;
      console.error('Unable to load assistance request timeline:', error);
      setErrorMessage('Unable to load this request timeline. Please try again.');
    }).finally(() => {
      if (!controller.signal.aborted) setIsLoading(false);
    });

    return () => controller.abort();
  }, [request]);

  if (!request) return null;

  return (
    <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/60 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="case-timeline-heading"
        className="ha-card max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-[var(--line)] p-5">
          <div className="min-w-0">
            <h2 id="case-timeline-heading" className="text-lg font-semibold tx-head">Case timeline</h2>
            <p className="mt-1 truncate text-sm tx-muted">{request.title}</p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost rounded-lg px-3 py-1.5 text-xs font-medium">
            Close
          </button>
        </header>

        <div className="max-h-[calc(85vh-76px)] overflow-y-auto p-5">
          {isLoading && <p role="status" className="text-sm tx-muted">Loading timeline...</p>}
          {errorMessage && <p role="alert" className="text-sm text-red-500">{errorMessage}</p>}
          {!isLoading && !errorMessage && events.length === 0 && (
            <p className="text-sm tx-muted">No timeline events have been recorded.</p>
          )}
          {!isLoading && !errorMessage && events.length > 0 && (
            <ol className="relative space-y-6 border-l border-[var(--line)] pl-5">
              {events.map((event, index) => (
                <li key={`${event.timestamp}-${event.eventType}-${index}`} className="relative">
                  <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full bg-[var(--primary)] ring-4 ring-[var(--surface)]" />
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <h3 className="text-sm font-semibold tx-head">{event.summary}</h3>
                    <time className="text-[11px] tx-muted" dateTime={event.timestamp}>
                      {new Date(event.timestamp).toLocaleString()}
                    </time>
                  </div>
                  <p className="mt-1 text-xs tx-muted">
                    {event.eventType} · {event.actorEmail || 'System'}
                  </p>
                  {event.details && <p className="mt-2 text-sm tx-body">{event.details}</p>}
                  {event.confidence !== null && (
                    <p className="mt-2 text-xs font-medium tx-muted">
                      Confidence: {Math.round(event.confidence * 100)}%
                    </p>
                  )}
                  {event.rationale && (
                    <p className="mt-1 text-sm leading-5 tx-body">{event.rationale}</p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>
    </div>
  );
}
