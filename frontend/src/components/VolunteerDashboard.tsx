import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import axios from 'axios';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

interface Volunteer {
  id: number;
  fullName: string;
  contactNumber: string;
  skills: string;
  isAvailable: boolean;
  latitude: number;
  longitude: number;
}

interface VolunteerFormData {
  FullName: string;
  ContactNumber: string;
  Skills: string;
  IsAvailable: boolean;
  Latitude: string;
  Longitude: string;
}

const initialFormData: VolunteerFormData = {
  FullName: '',
  ContactNumber: '',
  Skills: '',
  IsAvailable: true,
  Latitude: '',
  Longitude: '',
};

const volunteersEndpoint = 'http://localhost:5129/api/volunteers';

export default function VolunteerDashboard() {
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [formData, setFormData] = useState<VolunteerFormData>(initialFormData);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);

  const fetchVolunteers = useCallback(async () => {
    try {
      const response = await axios.get<Volunteer[]>(volunteersEndpoint);
      setVolunteers(response.data);
      setErrorMessage(null);
    } catch (error: unknown) {
      console.error('Unable to load volunteers:', error);
      setErrorMessage('Unable to load volunteers. Please try again later.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void fetchVolunteers();
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [fetchVolunteers]);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, type, value, checked } = event.target;
    setFormData((previous) => ({
      ...previous,
      [name]: type === 'checkbox' ? checked : value,
    }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitMessage(null);

    const token = localStorage.getItem('jwt');
    if (!token) {
      setSubmitMessage('You must be logged in to register a volunteer.');
      return;
    }

    setIsSubmitting(true);

    try {
      await axios.post(
        volunteersEndpoint,
        {
          FullName: formData.FullName.trim(),
          ContactNumber: formData.ContactNumber.trim(),
          Skills: formData.Skills.trim(),
          IsAvailable: formData.IsAvailable,
          Latitude: Number(formData.Latitude),
          Longitude: Number(formData.Longitude),
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      setFormData(initialFormData);
      await fetchVolunteers();
    } catch (error: unknown) {
      console.error('Unable to register volunteer:', error);
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        setSubmitMessage('Your session has expired. Please log in again to register a volunteer.');
      } else {
        setSubmitMessage('Unable to register volunteer. Please check the form and try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main>
      <h1>Volunteer Dashboard</h1>
      <section aria-labelledby='register-volunteer-title'>
        <h2 id='register-volunteer-title'>Register Volunteer</h2>
        <form onSubmit={handleSubmit}>
          <div>
            <label htmlFor='FullName'>Full Name</label>
            <input
              id='FullName'
              name='FullName'
              type='text'
              value={formData.FullName}
              onChange={handleInputChange}
              required
            />
          </div>
          <div>
            <label htmlFor='ContactNumber'>Contact Number</label>
            <input
              id='ContactNumber'
              name='ContactNumber'
              type='tel'
              value={formData.ContactNumber}
              onChange={handleInputChange}
              required
            />
          </div>
          <div>
            <label htmlFor='Skills'>Skills</label>
            <input id='Skills' name='Skills' type='text' value={formData.Skills} onChange={handleInputChange} required />
          </div>
          <div>
            <label htmlFor='Latitude'>Latitude</label>
            <input
              id='Latitude'
              name='Latitude'
              type='number'
              step='any'
              value={formData.Latitude}
              onChange={handleInputChange}
              required
            />
          </div>
          <div>
            <label htmlFor='Longitude'>Longitude</label>
            <input
              id='Longitude'
              name='Longitude'
              type='number'
              step='any'
              value={formData.Longitude}
              onChange={handleInputChange}
              required
            />
          </div>
          <label>
            <input
              name='IsAvailable'
              type='checkbox'
              checked={formData.IsAvailable}
              onChange={handleInputChange}
            />
            Available
          </label>
          <button type='submit' disabled={isSubmitting}>
            {isSubmitting ? 'Registering...' : 'Register Volunteer'}
          </button>
        </form>
        {submitMessage && <p role='alert'>{submitMessage}</p>}
      </section>

      {isLoading ? (
        <p>Loading volunteers...</p>
      ) : errorMessage ? (
        <p role='alert'>{errorMessage}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope='col'>Full Name</th>
              <th scope='col'>Contact Number</th>
              <th scope='col'>Skills</th>
              <th scope='col'>Is Available</th>
              <th scope='col'>Latitude</th>
              <th scope='col'>Longitude</th>
            </tr>
          </thead>
          <tbody>
            {volunteers.map((volunteer) => (
              <tr key={volunteer.id}>
                <td>{volunteer.fullName}</td>
                <td>{volunteer.contactNumber}</td>
                <td>{volunteer.skills}</td>
                <td>{volunteer.isAvailable ? 'Yes' : 'No'}</td>
                <td>{volunteer.latitude}</td>
                <td>{volunteer.longitude}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <MapContainer center={[6.8412, 80.0034]} zoom={10} style={{ height: '400px', width: '100%' }}>
        <TileLayer
          attribution='&copy; OpenStreetMap contributors'
          url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
        />
        {volunteers
          .filter(
            (volunteer) =>
              Number.isFinite(volunteer.latitude) &&
              Number.isFinite(volunteer.longitude) &&
              volunteer.latitude !== 0 &&
              volunteer.longitude !== 0,
          )
          .map((volunteer) => (
            <Marker key={volunteer.id} position={[volunteer.latitude, volunteer.longitude]}>
              <Popup>
                <strong>{volunteer.fullName}</strong>
                <br />
                Skills: {volunteer.skills}
                <br />
                Contact Number: {volunteer.contactNumber}
              </Popup>
            </Marker>
          ))}
      </MapContainer>
    </main>
  );
}