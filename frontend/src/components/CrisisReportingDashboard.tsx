import React, { useState } from 'react';
import axios from 'axios';
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

interface AssistanceRequestForm {
  title: string;
  description: string;
  crisisType: string;
  severity: string;
  contactNumber: string;
}

const defaultCenter: [number, number] = [6.9271, 79.8612];

// Fix default Leaflet marker icons in Vite
const iconDefault = L.Icon.Default.prototype as L.Icon.Default & { _getIconUrl?: () => string };
delete iconDefault._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

const LocationMarker = ({
  position,
  setPosition,
}: {
  position: L.LatLng | null;
  setPosition: (latlng: L.LatLng) => void;
}) => {
  useMapEvents({
    click(event) {
      setPosition(event.latlng);
    },
  });

  return position ? <Marker position={position} /> : null;
};

export default function CrisisReportingDashboard() {
  const [position, setPosition] = useState<L.LatLng | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const [formData, setFormData] = useState<AssistanceRequestForm>({
    title: '',
    description: '',
    crisisType: 'Flood',
    severity: '0',
    contactNumber: '',
  });

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = event.target;
    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);

    if (!position) {
      setFeedback({
        message: 'Please select a precise location on the map before submitting.',
        type: 'error',
      });
      return;
    }

    setIsSubmitting(true);

    const payload = {
      Title: formData.title,
      Description: formData.description,
      CrisisType: formData.crisisType,
      Severity: Number(formData.severity),
      Latitude: position.lat,
      Longitude: position.lng,
      contactNumber: formData.contactNumber,
      Status: 'Pending',
    };

    try {
      await axios.post('http://localhost:5129/api/AssistanceRequests', payload);

      setFeedback({
        message: 'Assistance request submitted successfully.',
        type: 'success',
      });
      setFormData({ title: '', description: '', crisisType: 'Flood', severity: '0', contactNumber: '' });
      setPosition(null);
    } catch (error: unknown) {
      const axiosError = error as { response?: { data?: { message?: string } } };
      console.error('Submission failed:', error);
      setFeedback({
        message:
          axiosError.response?.data?.message ||
          'Unable to submit the request. Please check the API and try again.',
        type: 'error',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: '1.5rem', maxWidth: '1200px', margin: '0 auto', padding: '2rem' }}>
      <div>
        <h2>Crisis Reporting Dashboard</h2>
        <p>Select the incident location and provide the request details.</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '1.5rem' }}>
        <div style={{ border: '1px solid #dfe3e8', borderRadius: '12px', overflow: 'hidden' }}>
          <MapContainer center={defaultCenter} zoom={7} style={{ height: '420px', width: '100%' }}>
            <TileLayer
              attribution='&copy; OpenStreetMap contributors'
              url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
            />
            <LocationMarker position={position} setPosition={setPosition} />
          </MapContainer>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '1rem', padding: '1.25rem', border: '1px solid #dfe3e8', borderRadius: '12px', background: '#fff' }}>
          <div>
            <label htmlFor='title'>Title</label>
            <input
              id='title'
              name='title'
              type='text'
              value={formData.title}
              onChange={handleInputChange}
              placeholder='Example: Flooding near the school'
              style={{ width: '100%', padding: '0.75rem', marginTop: '0.35rem' }}
              required
            />
          </div>

          <div>
            <label htmlFor='description'>Description</label>
            <textarea
              id='description'
              name='description'
              value={formData.description}
              onChange={handleInputChange}
              rows={5}
              placeholder='Describe the emergency situation'
              style={{ width: '100%', padding: '0.75rem', marginTop: '0.35rem' }}
              required
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div>
              <label htmlFor='crisisType'>Crisis Type</label>
              <select
                id='crisisType'
                name='crisisType'
                value={formData.crisisType}
                onChange={handleInputChange}
                style={{ width: '100%', padding: '0.75rem', marginTop: '0.35rem' }}
              >
                <option value='Flood'>Flood</option>
                <option value='Earthquake'>Earthquake</option>
                <option value='Fire'>Fire</option>
                <option value='Medical'>Medical</option>
                <option value='Shelter'>Shelter</option>
              </select>
            </div>

            <div>
              <label htmlFor='severity'>Severity</label>
              <select
                id='severity'
                name='severity'
                value={formData.severity}
                onChange={handleInputChange}
                style={{ width: '100%', padding: '0.75rem', marginTop: '0.35rem' }}
              >
                <option value='0'>Low</option>
                <option value='1'>Medium</option>
                <option value='2'>High</option>
                <option value='3'>Critical</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor='contactNumber'>Contact Number (optional)</label>
            <input
              id='contactNumber'
              name='contactNumber'
              type='tel'
              value={formData.contactNumber}
              onChange={handleInputChange}
              placeholder='Example: +94 77 123 4567'
              style={{ width: '100%', padding: '0.75rem', marginTop: '0.35rem' }}
            />
          </div>

          <div>
            <strong>Selected location:</strong>{' '}
            {position ? `${position.lat.toFixed(5)}, ${position.lng.toFixed(5)}` : 'Not selected'}
          </div>

          {feedback && (
            <div
              style={{
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                background: feedback.type === 'success' ? '#e8f5e9' : '#fdecea',
                color: feedback.type === 'success' ? '#1b5e20' : '#b71c1c',
              }}
            >
              {feedback.message}
            </div>
          )}

          <button type='submit' disabled={isSubmitting} style={{ padding: '0.85rem 1rem', cursor: isSubmitting ? 'not-allowed' : 'pointer' }}>
            {isSubmitting ? 'Submitting...' : 'Submit Assistance Request'}
          </button>
        </form>
      </div>
    </div>
  );
}