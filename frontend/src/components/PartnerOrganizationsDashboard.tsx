import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import '../context/useTheme';
import Sidebar from './Sidebar';

type OrganizationType = 'NGO' | 'Government' | 'Medical' | 'Logistics' | 'Community';

interface PartnerOrganization {
  id: string;
  name: string;
  organizationType: OrganizationType;
  contactPerson: string;
  contactEmail: string;
  contactPhone: string;
  operationalArea: string;
  capabilities: string;
  isActive: boolean;
  createdAt: string;
}

interface AssistanceRequest {
  id: string;
  title: string;
  status: string | number;
  assignedPartnerId: string | null;
}

interface PartnerForm {
  name: string;
  organizationType: OrganizationType;
  contactPerson: string;
  contactEmail: string;
  contactPhone: string;
  operationalArea: string;
  capabilities: string;
  isActive: boolean;
}

const emptyForm: PartnerForm = {
  name: '',
  organizationType: 'NGO',
  contactPerson: '',
  contactEmail: '',
  contactPhone: '',
  operationalArea: '',
  capabilities: '',
  isActive: true,
};

const isActiveRequest = (status: string | number) =>
  !['Resolved', 'Closed', '3', '4'].includes(String(status));

export default function PartnerOrganizationsDashboard() {
  const [partners, setPartners] = useState<PartnerOrganization[]>([]);
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [selectedPartners, setSelectedPartners] = useState<Record<string, string>>({});
  const [form, setForm] = useState<PartnerForm>(emptyForm);
  const [editingPartnerId, setEditingPartnerId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const loadData = async () => {
      try {
        const [partnerResponse, requestResponse] = await Promise.all([
          axiosClient.get<PartnerOrganization[]>('/partners', { signal: controller.signal }),
          axiosClient.get<AssistanceRequest[]>('/assistancerequests', { signal: controller.signal }),
        ]);
        if (controller.signal.aborted) return;

        setPartners(partnerResponse.data);
        const activeRequests = requestResponse.data.filter((request) => isActiveRequest(request.status));
        setRequests(activeRequests);
        setSelectedPartners(Object.fromEntries(
          activeRequests
            .filter((request) => request.assignedPartnerId)
            .map((request) => [request.id, request.assignedPartnerId ?? '']),
        ));
      } catch (error: unknown) {
        if (axios.isCancel(error)) return;
        console.error('Unable to load partner coordination data:', error);
        setErrorMessage('Unable to load partner organisations and active requests.');
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    };

    void loadData();
    return () => controller.abort();
  }, []);

  const resetForm = () => {
    setForm(emptyForm);
    setEditingPartnerId(null);
  };

  const handleSavePartner = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const response = editingPartnerId
        ? await axiosClient.put<PartnerOrganization>(`/partners/${editingPartnerId}`, form)
        : await axiosClient.post<PartnerOrganization>('/partners', form);
      setPartners((current) => editingPartnerId
        ? current.map((partner) => partner.id === editingPartnerId ? response.data : partner)
        : [...current, response.data].sort((a, b) => a.name.localeCompare(b.name)));
      setSuccessMessage(editingPartnerId ? 'Partner organisation updated.' : 'Partner organisation registered.');
      resetForm();
    } catch (error: unknown) {
      console.error('Unable to save partner organisation:', error);
      setErrorMessage('Unable to save the partner organisation. Check the details and try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleEditPartner = (partner: PartnerOrganization) => {
    setEditingPartnerId(partner.id);
    setForm({
      name: partner.name,
      organizationType: partner.organizationType,
      contactPerson: partner.contactPerson,
      contactEmail: partner.contactEmail,
      contactPhone: partner.contactPhone,
      operationalArea: partner.operationalArea,
      capabilities: partner.capabilities,
      isActive: partner.isActive,
    });
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const handleAssignPartner = async (request: AssistanceRequest) => {
    const partnerId = selectedPartners[request.id];
    if (!partnerId) return;

    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await axiosClient.put(`/assistancerequests/${request.id}/assign-partner`, { partnerId });
      setRequests((current) => current.map((item) =>
        item.id === request.id ? { ...item, assignedPartnerId: partnerId } : item,
      ));
      setSuccessMessage('Partner assigned to the assistance request.');
    } catch (error: unknown) {
      console.error('Unable to assign partner to assistance request:', error);
      setErrorMessage('Unable to assign the selected partner to this request.');
    }
  };

  const activePartners = partners.filter((partner) => partner.isActive);

  return (
    <div className="ha-page flex min-h-screen">
      <Sidebar activeTab="partners" />
      <main className="min-w-0 flex-1 overflow-auto p-5 sm:p-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="tx-muted text-xs font-semibold uppercase tracking-[0.18em]">Coordination workspace</p>
              <h1 className="tx-head mt-1 text-2xl font-semibold">Partner Organisations</h1>
              <p className="tx-muted mt-1 text-sm">Register response partners and coordinate active assistance requests.</p>
            </div>
            <Link to="/coordinator" className="text-sm font-medium text-[var(--link)] hover:text-[var(--link-hover)]">
              Operations overview
            </Link>
          </header>

          {errorMessage && <div role="alert" className="ha-attn rounded-lg p-3 text-sm text-[var(--tile-red-fg)]">{errorMessage}</div>}
          {successMessage && <div role="status" className="rounded-lg border border-[var(--line)] bg-[var(--tile-green-bg)] p-3 text-sm text-[var(--tile-green-fg)]">{successMessage}</div>}

          <section className="ha-card rounded-xl p-5" aria-labelledby="partner-form-heading">
            <h2 id="partner-form-heading" className="tx-head text-base font-semibold">
              {editingPartnerId ? 'Update partner organisation' : 'Register partner organisation'}
            </h2>
            <form onSubmit={(event) => void handleSavePartner(event)} className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="tx-body text-sm">
                Organisation name
                <input required maxLength={200} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface-2)] px-3 py-2 tx-head" />
              </label>
              <label className="tx-body text-sm">
                Type
                <select value={form.organizationType} onChange={(event) => setForm({ ...form, organizationType: event.target.value as OrganizationType })} className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface-2)] px-3 py-2 tx-head">
                  {(['NGO', 'Government', 'Medical', 'Logistics', 'Community'] as OrganizationType[]).map((type) => <option key={type} value={type}>{type}</option>)}
                </select>
              </label>
              <label className="tx-body text-sm">
                Contact person
                <input required maxLength={200} value={form.contactPerson} onChange={(event) => setForm({ ...form, contactPerson: event.target.value })} className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface-2)] px-3 py-2 tx-head" />
              </label>
              <label className="tx-body text-sm">
                Contact email
                <input required type="email" maxLength={320} value={form.contactEmail} onChange={(event) => setForm({ ...form, contactEmail: event.target.value })} className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface-2)] px-3 py-2 tx-head" />
              </label>
              <label className="tx-body text-sm">
                Contact phone
                <input required maxLength={50} value={form.contactPhone} onChange={(event) => setForm({ ...form, contactPhone: event.target.value })} className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface-2)] px-3 py-2 tx-head" />
              </label>
              <label className="tx-body text-sm">
                Operational area
                <input required maxLength={300} value={form.operationalArea} onChange={(event) => setForm({ ...form, operationalArea: event.target.value })} className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface-2)] px-3 py-2 tx-head" />
              </label>
              <label className="tx-body text-sm sm:col-span-2">
                Capabilities
                <textarea required maxLength={2000} rows={2} value={form.capabilities} onChange={(event) => setForm({ ...form, capabilities: event.target.value })} className="mt-1 w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface-2)] px-3 py-2 tx-head" />
              </label>
              <label className="tx-body flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" checked={form.isActive} onChange={(event) => setForm({ ...form, isActive: event.target.checked })} />
                Active partner
              </label>
              <div className="flex gap-2 sm:col-span-2">
                <button type="submit" disabled={isSaving} className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--primary-hover)] disabled:opacity-60">
                  {isSaving ? 'Saving...' : editingPartnerId ? 'Save changes' : 'Register partner'}
                </button>
                {editingPartnerId && <button type="button" onClick={resetForm} className="rounded-lg border border-[var(--line-btn)] px-4 py-2 text-sm tx-body">Cancel</button>}
              </div>
            </form>
          </section>

          <section className="ha-card overflow-hidden rounded-xl" aria-labelledby="registered-partners-heading">
            <div className="ha-bb p-5">
              <h2 id="registered-partners-heading" className="tx-head text-base font-semibold">Registered partners</h2>
            </div>
            {isLoading ? (
              <p role="status" className="tx-muted p-5 text-sm">Loading coordination data...</p>
            ) : partners.length === 0 ? (
              <p className="tx-muted p-5 text-sm">No partner organisations are registered.</p>
            ) : (
              <div className="divide-y divide-[var(--line-soft)]">
                {partners.map((partner) => (
                  <article key={partner.id} className="ha-row flex flex-wrap items-start justify-between gap-4 p-5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="tx-head font-semibold">{partner.name}</h3>
                        <span className="ha-pill pill-blue rounded-full px-2 py-0.5 text-[11px]">{partner.organizationType}</span>
                        <span className={`ha-pill rounded-full px-2 py-0.5 text-[11px] ${partner.isActive ? 'pill-green' : 'pill-slate'}`}>
                          {partner.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      <p className="tx-muted mt-1 text-sm">{partner.contactPerson} · {partner.contactEmail} · {partner.contactPhone}</p>
                      <p className="tx-body mt-2 text-sm">{partner.operationalArea}</p>
                      <p className="tx-muted mt-1 text-sm">{partner.capabilities}</p>
                    </div>
                    <button type="button" onClick={() => handleEditPartner(partner)} className="rounded-lg border border-[var(--line-btn)] px-3 py-1.5 text-xs font-semibold tx-body">
                      Edit
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="ha-card overflow-hidden rounded-xl" aria-labelledby="partner-assignment-heading">
            <div className="ha-bb p-5">
              <h2 id="partner-assignment-heading" className="tx-head text-base font-semibold">Assign partners to active requests</h2>
            </div>
            {isLoading ? (
              <p className="tx-muted p-5 text-sm">Loading active requests...</p>
            ) : requests.length === 0 ? (
              <p className="tx-muted p-5 text-sm">There are no active assistance requests to assign.</p>
            ) : (
              <div className="divide-y divide-[var(--line-soft)]">
                {requests.map((request) => (
                  <div key={request.id} className="ha-row flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="tx-head truncate text-sm font-medium">{request.title}</p>
                      <p className="tx-muted mt-0.5 text-xs">Request {request.id}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="sr-only" htmlFor={`partner-${request.id}`}>Partner for {request.title}</label>
                      <select
                        id={`partner-${request.id}`}
                        value={selectedPartners[request.id] ?? ''}
                        onChange={(event) => setSelectedPartners((current) => ({ ...current, [request.id]: event.target.value }))}
                        className="max-w-xs rounded-lg border border-[var(--line-btn)] bg-[var(--surface-2)] px-3 py-2 text-sm tx-head"
                      >
                        <option value="">Select an active partner</option>
                        {activePartners.map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
                      </select>
                      <button
                        type="button"
                        disabled={!selectedPartners[request.id] || activePartners.length === 0}
                        onClick={() => void handleAssignPartner(request)}
                        className="rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Assign partner
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
