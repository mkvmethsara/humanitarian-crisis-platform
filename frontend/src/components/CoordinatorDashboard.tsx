import { useEffect, useState } from 'react';
import axios from 'axios';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

interface AssistanceRequest {
  id: number;
  title: string;
  crisisType: string;
  severity: number;
  Location?: string;
  location?: string;
  latitude: number;
  longitude: number;
  contactNumber: string | null;
}

const mapCenter: [number, number] = [7.8731, 80.7718];

const severityLabels: Record<number, string> = {
  0: 'Low',
  1: 'Medium',
  2: 'High',
  3: 'Critical',
};

const severityValues: Record<string, number> = {
  Low: 0,
  Medium: 1,
  High: 2,
  Critical: 3,
};

const parseLocation = (location: string | undefined): [number, number] | null => {
  if (!location) {
    return null;
  }

  const coordinates = location.split(',').map((coordinate) => Number(coordinate.trim()));
  if (coordinates.length !== 2 || coordinates.some((coordinate) => !Number.isFinite(coordinate))) {
    return null;
  }

  return [coordinates[0], coordinates[1]];
};

const getRequestPosition = (request: AssistanceRequest): [number, number] =>
  parseLocation(request.Location ?? request.location) ?? [request.latitude, request.longitude];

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

  const handleOverrideSeverity = async (id: number, newSeverity: string) => {
    if (!token) {
      setErrorMessage('Your session has expired. Please log in to override severity.');
      return;
    }

    try {
      await axios.put(`http://localhost:5129/api/assistancerequests/${id}/override-severity`, newSeverity, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      const severity = severityValues[newSeverity];
      setRequests((currentRequests) =>
        currentRequests.map((request) => (request.id === id ? { ...request, severity } : request)),
      );
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const responseData = error.response?.data;
        const responseMessage =
          typeof responseData === 'string'
            ? responseData
            : responseData && typeof responseData === 'object' && 'message' in responseData
              ? String(responseData.message)
              : null;

        setErrorMessage(responseMessage || 'Unable to override request severity. Please try again.');
      } else {
        setErrorMessage('Unable to override request severity. Please try again.');
      }
    }
  };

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
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr)', gap: '1.5rem' }}>
          <div style={{ overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: '12px', background: '#fff' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead style={{ background: '#f8fafc' }}>
                <tr>
                  {['Title', 'Crisis Type', 'Severity', 'Location', 'Contact Number', 'Actions'].map((heading) => (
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
                    <td style={{ padding: '1rem', borderBottom: '1px solid #f1f5f9' }}>
                      <select
                        value={severityLabels[request.severity] ?? ''}
                        onChange={(event) => void handleOverrideSeverity(request.id, event.target.value)}
                        aria-label={`Override severity for ${request.title}`}
                      >
                        {Object.keys(severityValues).map((severity) => (
                          <option key={severity} value={severity}>
                            {severity}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {requests.length === 0 && <p style={{ padding: '1rem', color: '#6b7280' }}>No assistance requests found.</p>}
          </div>

          <div style={{ minHeight: '420px', border: '1px solid #e5e7eb', borderRadius: '12px', overflow: 'hidden' }}>
            <MapContainer center={mapCenter} zoom={7} style={{ height: '100%', minHeight: '420px', width: '100%' }}>
              <TileLayer
                attribution='&copy; OpenStreetMap contributors'
                url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
              />
              {requests.map((request) => {
                return (
                  <Marker key={request.id} position={getRequestPosition(request)}>
                    <Popup>
                      <strong>{request.title}</strong>
                      <br />
                      Severity: {severityLabels[request.severity] ?? request.severity}
                    </Popup>
                  </Marker>
                );
              })}
            </MapContainer>
          </div>
        </div>
      )}
    </main>
  );
}
