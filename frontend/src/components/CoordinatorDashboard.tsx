import { useEffect, useState } from 'react';
import axios from 'axios';

interface AssistanceRequest {
  id: number;
  title: string;
  crisisType: string;
  severity: number;
  latitude: number;
  longitude: number;
  contactNumber: string | null;
}

const severityLabels: Record<number, string> = {
  0: 'Low',
  1: 'Medium',
  2: 'High',
  3: 'Critical',
};

export default function CoordinatorDashboard() {
  const token = localStorage.getItem('jwt');
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [isLoading, setIsLoading] = useState(token !== null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    token ? null : 'Your session has expired. Please log in to view requests.',
  );

  useEffect(() => {
    const controller = new AbortController();

    if (!token) {
      return () => controller.abort();
    }

    const fetchRequests = async () => {
      try {
        const response = await axios.get<AssistanceRequest[]>(
          'http://localhost:5129/api/assistancerequests',
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
          },
        );

        setRequests(response.data);
      } catch (error: unknown) {
        if (axios.isCancel(error)) {
          return;
        }

        if (axios.isAxiosError(error)) {
          const responseData = error.response?.data;
          const responseMessage =
            typeof responseData === 'string'
              ? responseData
              : responseData && typeof responseData === 'object' && 'message' in responseData
                ? String(responseData.message)
                : null;

          setErrorMessage(responseMessage || 'Unable to load assistance requests. Please try again.');
        } else {
          setErrorMessage('Unable to load assistance requests. Please try again.');
        }
      } finally {
        setIsLoading(false);
      }
    };

    void fetchRequests();

    return () => controller.abort();
  }, [token]);

  return (
    <main style={{ maxWidth: '1200px', margin: '0 auto', padding: '2rem' }}>
      <header style={{ marginBottom: '1.5rem' }}>
        <h1 style={{ margin: 0, fontSize: '2rem' }}>Request Management</h1>
        <p style={{ marginTop: '0.5rem', color: '#6b7280' }}>
          Review and coordinate reported assistance requests.
        </p>
      </header>

      {isLoading && <p role='status'>Loading assistance requests...</p>}

      {errorMessage && (
        <div
          role='alert'
          style={{
            padding: '1rem',
            borderRadius: '8px',
            background: '#fdecea',
            color: '#b71c1c',
          }}
        >
          {errorMessage}
        </div>
      )}

      {!isLoading && !errorMessage && (
        <div style={{ overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: '12px', background: '#fff' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead style={{ background: '#f8fafc' }}>
              <tr>
                {['Title', 'Crisis Type', 'Severity', 'Location', 'Contact Number'].map((heading) => (
                  <th key={heading} scope='col' style={{ padding: '1rem', borderBottom: '1px solid #e5e7eb' }}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => (
                <tr key={request.id}>
                  <td style={{ padding: '1rem', borderBottom: '1px solid #f1f5f9' }}>{request.title}</td>
                  <td style={{ padding: '1rem', borderBottom: '1px solid #f1f5f9' }}>{request.crisisType}</td>
                  <td style={{ padding: '1rem', borderBottom: '1px solid #f1f5f9' }}>
                    {severityLabels[request.severity] ?? request.severity}
                  </td>
                  <td style={{ padding: '1rem', borderBottom: '1px solid #f1f5f9' }}>
                    {request.latitude.toFixed(5)}, {request.longitude.toFixed(5)}
                  </td>
                  <td style={{ padding: '1rem', borderBottom: '1px solid #f1f5f9' }}>
                    {request.contactNumber || 'Not provided'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {requests.length === 0 && <p style={{ padding: '1rem', color: '#6b7280' }}>No assistance requests found.</p>}
        </div>
      )}
    </main>
  );
}
