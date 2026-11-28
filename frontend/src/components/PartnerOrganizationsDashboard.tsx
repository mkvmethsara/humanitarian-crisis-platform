import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import '../context/useTheme';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';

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

const organizationTypes: OrganizationType[] = ['NGO', 'Government', 'Medical', 'Logistics', 'Community'];

const orgTypePill: Record<OrganizationType, string> = {
  NGO: 'pill-teal',
  Government: 'pill-blue',
  Medical: 'pill-red',
  Logistics: 'pill-amber',
  Community: 'pill-violet',
};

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

const inputClass =
  'mt-1.5 w-full rounded-full border border-[var(--line-btn)] bg-[var(--surface-2)] px-4 py-2.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]';
const textareaClass =
  'mt-1.5 w-full rounded-2xl border border-[var(--line-btn)] bg-[var(--surface-2)] p-3.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]';

const isActiveRequest = (status: string | number) =>
  !['Resolved', 'Closed', '3', '4'].includes(String(status));

export default function PartnerOrganizationsDashboard() {
  const [partners, setPartners] = useState<PartnerOrganization[]>([]);
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [selectedPartners, setSelectedPartners] = useState<Record<string, string>>({});
  const [typeFilter, setTypeFilter] = useState<'ALL' | OrganizationType>('ALL');
  const [form, setForm] = useState<PartnerForm>(emptyForm);
  const [editingPartnerId, setEditingPartnerId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [formValidationError, setFormValidationError] = useState<string | null>(null);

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
    setFormValidationError(null);
  };

  const handleSavePartner = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedForm: PartnerForm = {
      ...form,
      name: form.name.trim(),
      contactPerson: form.contactPerson.trim(),
      contactEmail: form.contactEmail.trim(),
      contactPhone: form.contactPhone.trim(),
      operationalArea: form.operationalArea.trim(),
      capabilities: form.capabilities.trim(),
    };

    if (!normalizedForm.name) {
      setFormValidationError('Organisation name is required.');
      return;
    }
    if (!normalizedForm.contactPerson) {
      setFormValidationError('Contact person is required.');
      return;
    }
    if (!normalizedForm.operationalArea) {
      setFormValidationError('Operational area is required.');
      return;
    }
    if (!normalizedForm.capabilities) {
      setFormValidationError('Capabilities are required.');
      return;
    }

    const phoneDigits = normalizedForm.contactPhone.replace(/\D/g, '');
    const validPhoneCharacters = /^\+?[0-9][0-9\s().-]*$/.test(normalizedForm.contactPhone);
    if (!validPhoneCharacters || phoneDigits.length < 7 || phoneDigits.length > 15) {
      setFormValidationError('Enter a valid contact phone number (7 to 15 digits).');
      return;
    }

    setFormValidationError(null);
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const response = editingPartnerId
        ? await axiosClient.put<PartnerOrganization>(`/partners/${editingPartnerId}`, normalizedForm)
        : await axiosClient.post<PartnerOrganization>('/partners', normalizedForm);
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
    setFormValidationError(null);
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
    document.getElementById('partner-form-section')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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
  const filteredPartners = typeFilter === 'ALL'
    ? partners
    : partners.filter((partner) => partner.organizationType === typeFilter);
  const assignedRequestsCount = requests.filter((request) => Boolean(request.assignedPartnerId)).length;

  const kpiCards = [
    {
      label: 'Registered partners',
      value: partners.length.toLocaleString(),
      sub: `${new Set(partners.map((p) => p.organizationType)).size} organisation categories`,
      subClass: 'tx-muted',
      glow: 'bg-teal-400/15',
    },
    {
      label: 'Active partners',
      value: activePartners.length.toLocaleString(),
      sub: 'Ready for coordination',
      subClass: 'fg-teal',
      glow: 'bg-emerald-400/15',
    },
    {
      label: 'Active requests',
      value: requests.length.toLocaleString(),
      sub: `${assignedRequestsCount} partner-assigned`,
      subClass: requests.length > 0 ? 'fg-amber' : 'tx-muted',
      glow: 'bg-amber-400/15',
    },
  ];

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="partners" />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Unified Top Bar */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Partner organisations</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="ha-card tx-body flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400/60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-teal-400" />
              </span>
              System connected
            </span>
            <HeaderActions />
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto px-8 py-7">
          <div className="mx-auto max-w-[1400px] space-y-6">
            {/* Page Title */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Partner organisations</h1>
                <p className="tx-muted mt-1 text-sm">
                  Register response partners and coordinate active assistance requests.
                </p>
              </div>
              <Link
                to="/coordinator"
                className="btn-ghost inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium transition-all duration-200"
              >
                <span aria-hidden="true">←</span> Operations overview
              </Link>
            </div>

            {errorMessage && (
              <div role="alert" className="rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3.5 text-sm text-red-400">
                {errorMessage}
              </div>
            )}
            {successMessage && (
              <div role="status" className="ha-pill pill-teal rounded-2xl px-5 py-3.5 text-sm font-medium">
                {successMessage}
              </div>
            )}

            {/* KPI Strip */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {kpiCards.map((card) => (
                <section
                  key={card.label}
                  className="ha-card ha-card-lift relative flex flex-col justify-between overflow-hidden rounded-3xl p-5"
                >
                  <div aria-hidden="true" className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl ${card.glow}`} />
                  <p className="relative z-10 text-xs font-medium uppercase tracking-wider tx-muted">{card.label}</p>
                  <p className="relative z-10 mt-3 text-3xl font-semibold leading-none tracking-tight tabular-nums tx-head">
                    {card.value}
                  </p>
                  <p className={`relative z-10 mt-3 text-xs font-medium ${card.subClass}`}>{card.sub}</p>
                </section>
              ))}
            </div>

            {/* Main 2-column grid: Registered Partners (left) + Register/Edit Form (right) */}
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <section
                className="ha-card overflow-hidden rounded-3xl lg:col-span-7"
                aria-labelledby="registered-partners-heading"
              >
                <div className="ha-bb space-y-3.5 px-6 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 id="registered-partners-heading" className="tx-head text-[15px] font-semibold">
                        Registered partners
                      </h2>
                      <p className="tx-muted mt-0.5 text-xs">
                        Verified relief agencies, medical teams, and community networks
                      </p>
                    </div>
                    <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                      {filteredPartners.length} shown
                    </span>
                  </div>

                  <div className="ha-tabs inline-flex flex-wrap gap-1 rounded-full p-1" role="group" aria-label="Filter partners by type">
                    <button
                      type="button"
                      onClick={() => setTypeFilter('ALL')}
                      className={`ha-tab ${typeFilter === 'ALL' ? 'ha-tab-active' : ''} rounded-full px-3 py-1 text-xs font-medium transition-all duration-200`}
                    >
                      All
                    </button>
                    {organizationTypes.map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setTypeFilter(type)}
                        className={`ha-tab ${typeFilter === type ? 'ha-tab-active' : ''} rounded-full px-3 py-1 text-xs font-medium transition-all duration-200`}
                      >
                        {type}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4">
                  {isLoading ? (
                    <p role="status" className="tx-muted px-2 py-8 text-center text-sm">Loading coordination data...</p>
                  ) : filteredPartners.length === 0 ? (
                    <div className="ha-subcard rounded-2xl px-5 py-10 text-center text-sm tx-muted">
                      {partners.length === 0
                        ? 'No partner organisations are registered yet.'
                        : `No ${typeFilter} partner organisations found.`}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredPartners.map((partner) => {
                        const isEditingThis = editingPartnerId === partner.id;
                        return (
                          <article
                            key={partner.id}
                            className={`ha-subcard rounded-2xl p-4 sm:p-5 ${isEditingThis ? 'border-[var(--primary)]' : ''}`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="tx-head text-sm font-semibold">{partner.name}</h3>
                                  <span className={`ha-pill ${orgTypePill[partner.organizationType] ?? 'pill-blue'} rounded-full px-2.5 py-0.5 text-[11px] font-medium`}>
                                    {partner.organizationType}
                                  </span>
                                  <span className={`ha-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${partner.isActive ? 'pill-green' : 'pill-slate'}`}>
                                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                                    {partner.isActive ? 'Active' : 'Inactive'}
                                  </span>
                                </div>

                                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tx-muted">
                                  <span className="tx-strong font-medium">{partner.contactPerson}</span>
                                  <span className="tx-faint">·</span>
                                  <a href={`mailto:${partner.contactEmail}`} className="ha-link">
                                    {partner.contactEmail}
                                  </a>
                                  <span className="tx-faint">·</span>
                                  <a href={`tel:${partner.contactPhone}`} className="ha-link">
                                    {partner.contactPhone}
                                  </a>
                                </div>

                                <p className="tx-body mt-2.5 text-xs font-medium">
                                  <span className="tx-muted font-normal">Area: </span>
                                  {partner.operationalArea}
                                </p>

                                <p className="tx-muted mt-1 text-xs leading-relaxed">
                                  {partner.capabilities}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleEditPartner(partner)}
                                className="btn-ghost shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200"
                              >
                                {isEditingThis ? 'Editing' : 'Edit'}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>

              {/* Register / Update Partner Form */}
              <section
                id="partner-form-section"
                className="ha-card rounded-3xl p-6 lg:sticky lg:top-6 lg:col-span-5"
                aria-labelledby="partner-form-heading"
              >
                <div className="ha-bb mb-5 flex items-center justify-between gap-2 pb-4">
                  <div>
                    <h2 id="partner-form-heading" className="tx-head text-[15px] font-semibold">
                      {editingPartnerId ? 'Update partner organisation' : 'Register partner organisation'}
                    </h2>
                    <p className="tx-muted mt-0.5 text-xs">
                      {editingPartnerId
                        ? 'Modify partner contact details, coverage, or status'
                        : 'Add a verified organisation to the response network'}
                    </p>
                  </div>
                  {editingPartnerId && (
                    <span className="ha-pill pill-amber rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                      Editing
                    </span>
                  )}
                </div>

                <form onSubmit={(event) => void handleSavePartner(event)} className="grid gap-3.5 sm:grid-cols-2">
                  {formValidationError && (
                    <div role="alert" className="ha-pill pill-red rounded-2xl px-4 py-3 text-xs font-medium sm:col-span-2">
                      {formValidationError}
                    </div>
                  )}
                  <label className="tx-muted block text-xs font-medium sm:col-span-2">
                    Organisation name
                    <input
                      required
                      maxLength={200}
                      placeholder="e.g. Sri Lanka Red Cross"
                      value={form.name}
                      onChange={(event) => setForm({ ...form, name: event.target.value })}
                      className={inputClass}
                    />
                  </label>

                  <label className="tx-muted block text-xs font-medium">
                    Type
                    <select
                      value={form.organizationType}
                      onChange={(event) => setForm({ ...form, organizationType: event.target.value as OrganizationType })}
                      className={inputClass}
                    >
                      {organizationTypes.map((type) => <option key={type} value={type}>{type}</option>)}
                    </select>
                  </label>

                  <label className="tx-muted block text-xs font-medium">
                    Contact person
                    <input
                      required
                      maxLength={200}
                      placeholder="Coordination Desk"
                      value={form.contactPerson}
                      onChange={(event) => setForm({ ...form, contactPerson: event.target.value })}
                      className={inputClass}
                    />
                  </label>

                  <label className="tx-muted block text-xs font-medium">
                    Contact email
                    <input
                      required
                      type="email"
                      maxLength={320}
                      placeholder="relief@org.lk"
                      value={form.contactEmail}
                      onChange={(event) => setForm({ ...form, contactEmail: event.target.value })}
                      className={inputClass}
                    />
                  </label>

                  <label className="tx-muted block text-xs font-medium">
                    Contact phone
                    <input
                      required
                      maxLength={50}
                      placeholder="+94 11 234 5678"
                      value={form.contactPhone}
                      onChange={(event) => setForm({ ...form, contactPhone: event.target.value })}
                      className={inputClass}
                    />
                  </label>

                  <label className="tx-muted block text-xs font-medium sm:col-span-2">
                    Operational area
                    <input
                      required
                      maxLength={300}
                      placeholder="e.g. Island-wide / Western Province"
                      value={form.operationalArea}
                      onChange={(event) => setForm({ ...form, operationalArea: event.target.value })}
                      className={inputClass}
                    />
                  </label>

                  <label className="tx-muted block text-xs font-medium sm:col-span-2">
                    Capabilities
                    <textarea
                      required
                      maxLength={2000}
                      rows={3}
                      placeholder="Emergency response, medical support, logistics, relief distribution..."
                      value={form.capabilities}
                      onChange={(event) => setForm({ ...form, capabilities: event.target.value })}
                      className={textareaClass}
                    />
                  </label>

                  <div className="pt-0.5 sm:col-span-2">
                    <label
                      className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all ${
                        form.isActive
                          ? 'border-[var(--primary)] bg-[var(--primary-soft)] tx-head'
                          : 'ha-subcard tx-muted'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={form.isActive}
                        onChange={(event) => setForm({ ...form, isActive: event.target.checked })}
                        className="sr-only"
                      />
                      <span className={`h-2 w-2 rounded-full ${form.isActive ? 'bg-teal-400' : 'bg-[var(--tx-faint)]'}`} />
                      Active partner
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2 sm:col-span-2">
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="btn-teal flex-1 rounded-full px-5 py-2.5 text-sm font-medium transition-all duration-200 disabled:opacity-60"
                    >
                      {isSaving ? 'Saving...' : editingPartnerId ? 'Save changes' : 'Register partner'}
                    </button>
                    {editingPartnerId && (
                      <button
                        type="button"
                        onClick={resetForm}
                        className="btn-ghost rounded-full px-4 py-2.5 text-xs font-medium transition-all duration-200"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              </section>
            </div>

            {/* Assign Partners to Active Requests */}
            <section className="ha-card overflow-hidden rounded-3xl" aria-labelledby="partner-assignment-heading">
              <div className="ha-bb flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <div>
                  <h2 id="partner-assignment-heading" className="tx-head text-[15px] font-semibold">
                    Assign partners to active requests
                  </h2>
                  <p className="tx-muted mt-0.5 text-xs">
                    Delegate open assistance requests to an active partner organisation
                  </p>
                </div>
                <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                  {requests.length} active
                </span>
              </div>

              <div className="p-4">
                {isLoading ? (
                  <p className="tx-muted px-2 py-8 text-center text-sm">Loading active requests...</p>
                ) : requests.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                    <div className="tile-teal mb-3 flex h-12 w-12 items-center justify-center rounded-full">
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                      </svg>
                    </div>
                    <p className="tx-head text-sm font-medium">All clear</p>
                    <p className="tx-muted mt-1 text-xs">There are no active assistance requests to assign right now.</p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {requests.map((request) => {
                      const assignedPartner = partners.find((p) => p.id === request.assignedPartnerId);
                      return (
                        <div key={request.id} className="ha-subcard flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="tx-head truncate text-sm font-medium">{request.title}</p>
                              {assignedPartner && (
                                <span className="ha-pill pill-green rounded-full px-2.5 py-0.5 text-[10px] font-medium">
                                  Assigned: {assignedPartner.name}
                                </span>
                              )}
                            </div>
                            <p className="tx-muted mt-0.5 font-mono text-[11px]" title={request.id}>
                              Request #{request.id.length > 10 ? request.id.slice(0, 8).toUpperCase() : request.id}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="sr-only" htmlFor={`partner-${request.id}`}>
                              Partner for {request.title}
                            </label>
                            <select
                              id={`partner-${request.id}`}
                              value={selectedPartners[request.id] ?? ''}
                              onChange={(event) => setSelectedPartners((current) => ({ ...current, [request.id]: event.target.value }))}
                              className="btn-ghost max-w-xs rounded-full px-3.5 py-2 text-xs font-medium outline-none focus:border-[var(--primary)]"
                            >
                              <option value="">Select an active partner</option>
                              {activePartners.map((partner) => (
                                <option key={partner.id} value={partner.id}>{partner.name}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!selectedPartners[request.id] || activePartners.length === 0}
                              onClick={() => void handleAssignPartner(request)}
                              className="btn-teal rounded-full px-4 py-2 text-xs font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              Assign partner
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}