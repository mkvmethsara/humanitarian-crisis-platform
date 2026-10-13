import { useCallback, useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

interface Shelter {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  totalCapacity: number;
  currentOccupancy: number;
  contactNumber: string;
  isFull: boolean;
}

interface ShelterFormData {
  name: string;
  latitude: string;
  longitude: string;
  totalCapacity: string;
  currentOccupancy: string;
  contactNumber: string;
}

const initialFormData: ShelterFormData = {
  name: '',
  latitude: '',
  longitude: '',
  totalCapacity: '',
  currentOccupancy: '',
  contactNumber: '',
};

export default function ShelterDashboard() {
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [formData, setFormData] = useState<ShelterFormData>(initialFormData);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);

  const fetchShelters = useCallback(async () => {
    try {
      const response = await axios.get<Shelter[]>('http://localhost:5129/api/shelters');
      setShelters(response.data);
      setErrorMessage(null);
    } catch (error: unknown) {
      console.error('Unable to load shelters:', error);
      setErrorMessage('Unable to load shelters. Please try again later.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchShelters();
  }, [fetchShelters]);

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitMessage(null);

    const token = localStorage.getItem('jwt');
    if (!token) {
      setSubmitMessage('You must be logged in to create a shelter.');
      return;
    }

    setIsSubmitting(true);

    try {
      await axios.post(
        'http://localhost:5129/api/shelters',
        {
          name: formData.name.trim(),
          latitude: Number(formData.latitude),
          longitude: Number(formData.longitude),
          totalCapacity: Number(formData.totalCapacity),
          currentOccupancy: Number(formData.currentOccupancy),
          contactNumber: formData.contactNumber.trim(),
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      setFormData(initialFormData);
      await fetchShelters();
    } catch (error: unknown) {
      console.error('Unable to create shelter:', error);
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        setSubmitMessage('Your session has expired. Please log in again to create a shelter.');
      } else {
        setSubmitMessage('Unable to create shelter. Please check the form and try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return <p>Loading shelters...</p>;
  }

  if (errorMessage) {
    return <p role='alert'>{errorMessage}</p>;
  }

  return (
    <main>
      <h1>Shelter Dashboard</h1>
      <section aria-labelledby='create-shelter-title'>
        <h2 id='create-shelter-title'>Create New Shelter</h2>
        <form onSubmit={handleSubmit}>
          <div>
            <label htmlFor='name'>Name</label>
            <input id='name' name='name' type='text' value={formData.name} onChange={handleInputChange} required />
          </div>
          <div>
            <label htmlFor='latitude'>Latitude</label>
            <input
              id='latitude'
              name='latitude'
              type='number'
              step='any'
              value={formData.latitude}
              onChange={handleInputChange}
              required
            />
          </div>
          <div>
            <label htmlFor='longitude'>Longitude</label>
            <input
              id='longitude'
              name='longitude'
              type='number'
              step='any'
              value={formData.longitude}
              onChange={handleInputChange}
              required
            />
          </div>
          <div>
            <label htmlFor='totalCapacity'>Total Capacity</label>
            <input
              id='totalCapacity'
              name='totalCapacity'
              type='number'
              min='0'
              value={formData.totalCapacity}
              onChange={handleInputChange}
              required
            />
          </div>
          <div>
            <label htmlFor='currentOccupancy'>Current Occupancy</label>
            <input
              id='currentOccupancy'
              name='currentOccupancy'
              type='number'
              min='0'
              value={formData.currentOccupancy}
              onChange={handleInputChange}
              required
            />
          </div>
          <div>
            <label htmlFor='contactNumber'>Contact Number</label>
            <input
              id='contactNumber'
              name='contactNumber'
              type='tel'
              value={formData.contactNumber}
              onChange={handleInputChange}
              required
            />
          </div>
          <button type='submit' disabled={isSubmitting}>
            {isSubmitting ? 'Creating...' : 'Create Shelter'}
          </button>
        </form>
        {submitMessage && <p role='alert'>{submitMessage}</p>}
      </section>
      <table>
        <thead>
          <tr>
            <th scope='col'>Name</th>
            <th scope='col'>Total Capacity</th>
            <th scope='col'>Current Occupancy</th>
            <th scope='col'>Contact Number</th>
            <th scope='col'>Is Full</th>
          </tr>
        </thead>
        <tbody>
          {shelters.map((shelter) => (
            <tr key={shelter.id}>
              <td>{shelter.name}</td>
              <td>{shelter.totalCapacity}</td>
              <td>{shelter.currentOccupancy}</td>
              <td>{shelter.contactNumber}</td>
              <td>{shelter.isFull ? 'Yes' : 'No'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <MapContainer center={[6.8412, 80.0034]} zoom={10} style={{ height: '400px', width: '100%' }}>
        <TileLayer
          attribution='&copy; OpenStreetMap contributors'
          url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
        />
        {shelters.map((shelter) => (
          <Marker key={shelter.id} position={[shelter.latitude, shelter.longitude]}>
            <Popup>
              <strong>{shelter.name}</strong>
              <br />
              Current Occupancy: {shelter.currentOccupancy}
              <br />
              Total Capacity: {shelter.totalCapacity}
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </main>
  );
}