import { useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import axiosClient from '../api/axiosClient';
import Sidebar from '../components/Sidebar';
import HeaderActions from '../components/HeaderActions';
import { useTheme } from '../context/useTheme';

interface HouseholdProfile {
  id: string;
  userId: string;
  fullName: string;
  phoneNumber: string;
  address: string;
  householdSize: number;
  hasElderlyOrChildren: boolean;
  accessibilityNeeds: string;
  medicalNotes: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  updatedAt: string;
}

interface AssistanceRequest {
  id: string;
  title: string;
  crisisType: string;
  status: string;
  severity: string;
  contactNumber?: string | null;
}

const emptyProfile: HouseholdProfile = {
  id: '',
  userId: '',
  fullName: '',
  phoneNumber: '',
  address: '',
  householdSize: 1,
  hasElderlyOrChildren: false,
  accessibilityNeeds: '',
  medicalNotes: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  updatedAt: '',
};

export default function CitizenProfile() {
  useTheme();
  const [profile, setProfile] = useState<HouseholdProfile>(emptyProfile);
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    Promise.all([
      axiosClient.get<HouseholdProfile>('/citizen/profile', { signal: controller.signal }),
      axiosClient.get<AssistanceRequest[]>('/citizen/requests', { signal: controller.signal }),
    ])
      .then(([profileResponse, requestsResponse]) => {
        if (!controller.signal.aborted) {
          setProfile(profileResponse.data);
          setRequests(requestsResponse.data);
        }
      })
      .catch((caught: unknown) => {
        if (!axios.isCancel(caught) && !controller.signal.aborted) {
          setError('Unable to load your household profile or past requests.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, []);

  const updateField = (field: keyof HouseholdProfile, value: string | number | boolean) => {
    setProfile((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setMessage(null);

    if (!profile.fullName.trim() || !profile.phoneNumber.trim() || !profile.address.trim()) {
      setError('Full name, phone number, and address are required.');
      return;
    }
    if (profile.householdSize < 1) {
      setError('Household size must be at least 1.');
      return;
    }

    setSaving(true);
    try {
      const response = await axiosClient.put<HouseholdProfile>('/citizen/profile', profile);
      setProfile(response.data);
      setMessage('Household profile saved.');
    } catch (caught: unknown) {
      if (axios.isAxiosError(caught)) {
        setError(typeof caught.response?.data === 'string'
          ? caught.response.data
          : 'Unable to save your household profile.');
      } else {
        setError('Unable to save your household profile.');
      }
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-3 py-2 text-[var(--tx-head)]';

  return (
    <div className="ha-page flex h-screen overflow-hidden">
      <Sidebar activeTab="citizen-profile" />
      <main className="min-w-0 flex-1 overflow-y-auto">
        <header className="ha-header sticky top-0 z-30 flex h-16 items-center justify-end px-6">
          <HeaderActions />
        </header>
        <div className="mx-auto max-w-6xl p-6">
          <h1 className="tx-head text-2xl font-semibold">Citizen Household Profile</h1>

          {loading ? (
            <p className="tx-muted mt-6">Loading profile...</p>
          ) : (
            <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
              <form onSubmit={handleSubmit} className="ha-card rounded-xl p-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="tx-body text-sm">Full name
                    <input className={inputClass} value={profile.fullName} onChange={(event) => updateField('fullName', event.target.value)} required />
                  </label>
                  <label className="tx-body text-sm">Phone number
                    <input className={inputClass} value={profile.phoneNumber} onChange={(event) => updateField('phoneNumber', event.target.value)} required />
                  </label>
                  <label className="tx-body text-sm sm:col-span-2">Address
                    <textarea className={inputClass} rows={2} value={profile.address} onChange={(event) => updateField('address', event.target.value)} required />
                  </label>
                  <label className="tx-body text-sm">Household size
                    <input type="number" min="1" className={inputClass} value={profile.householdSize} onChange={(event) => updateField('householdSize', Number(event.target.value))} />
                  </label>
                  <label className="tx-body flex items-center gap-2 pt-7 text-sm">
                    <input type="checkbox" checked={profile.hasElderlyOrChildren} onChange={(event) => updateField('hasElderlyOrChildren', event.target.checked)} />
                    Elderly or children in household
                  </label>
                  <label className="tx-body text-sm sm:col-span-2">Accessibility needs
                    <textarea className={inputClass} rows={2} value={profile.accessibilityNeeds} onChange={(event) => updateField('accessibilityNeeds', event.target.value)} />
                  </label>
                  <label className="tx-body text-sm sm:col-span-2">Medical notes
                    <textarea className={inputClass} rows={3} value={profile.medicalNotes} onChange={(event) => updateField('medicalNotes', event.target.value)} />
                  </label>
                  <label className="tx-body text-sm">Emergency contact name
                    <input className={inputClass} value={profile.emergencyContactName} onChange={(event) => updateField('emergencyContactName', event.target.value)} />
                  </label>
                  <label className="tx-body text-sm">Emergency contact phone
                    <input className={inputClass} value={profile.emergencyContactPhone} onChange={(event) => updateField('emergencyContactPhone', event.target.value)} />
                  </label>
                </div>

                {error && <p className="fg-red mt-4 text-sm">{error}</p>}
                {message && <p className="fg-green mt-4 text-sm">{message}</p>}
                <button type="submit" disabled={saving} className="mt-5 rounded-lg bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
                  {saving ? 'Saving...' : 'Save household profile'}
                </button>
              </form>

              <section className="ha-card rounded-xl p-5">
                <h2 className="tx-head text-lg font-semibold">My Past Requests</h2>
                {requests.length === 0 ? (
                  <p className="tx-muted mt-4 text-sm">No assistance requests submitted yet.</p>
                ) : (
                  <div className="ha-divide mt-4">
                    {requests.map((request) => (
                      <article key={request.id} className="py-3">
                        <p className="tx-strong text-sm font-semibold">{request.title}</p>
                        <p className="tx-muted mt-1 text-xs">{request.crisisType} - {request.status}</p>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
