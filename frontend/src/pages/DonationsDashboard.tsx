import { useCallback, useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import axiosClient from '../api/axiosClient';
import '../context/useTheme';
import HeaderActions from '../components/HeaderActions';
import Sidebar from '../components/Sidebar';
import { useAuth } from '../context/AuthContext';

type DonationType = 'Monetary' | 'Supply';
type DonationStatus = 'Pledged' | 'Received' | 'Allocated';

interface Donation {
  id: string;
  donorName: string;
  donorEmail: string | null;
  donationType: DonationType;
  amount: number | null;
  itemDescription: string | null;
  quantity: number | null;
  campaignId: number | null;
  category: string;
  allocatedTargetType: string | null;
  allocatedTargetName: string | null;
  allocatedAmount: number | null;
  isFlagged: boolean;
  flagReason: string | null;
  reviewStatus: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  status: DonationStatus;
  createdAt: string;
}

interface DonationListResponse {
  donations: Donation[];
  summary: {
    totalMonetaryAmount: number;
    totalSupplyItems: number;
    countByStatus: Record<DonationStatus, number>;
  };
}

interface DonationForm {
  donorName: string;
  donorEmail: string;
  donationType: DonationType;
  amount: string;
  itemDescription: string;
  quantity: string;
  campaignId: string;
  category: string;
}

const emptyForm: DonationForm = {
  donorName: '',
  donorEmail: '',
  donationType: 'Monetary',
  amount: '',
  itemDescription: '',
  quantity: '',
  campaignId: '',
  category: 'General Relief',
};

interface Campaign {
  id: number;
  title: string;
  description: string;
  targetAmount: number;
  raisedAmount: number;
  totalExpenditures: number;
  availableFunds: number;
  startDate: string;
  endDate: string;
  status: 'Active' | 'Completed' | 'Paused';
}

interface TransparencyReport {
  totalMonetaryReceived: number;
  totalMaterialItemsReceived: number;
  totalAllocated: number;
  unallocatedBalance: number;
  expenditureByCategory: { category: string; amount: number }[];
  campaigns: {
    campaignId: number;
    title: string;
    targetAmount: number;
    raisedAmount: number;
    allocatedAmount: number;
    totalExpenditure: number;
    availableBalance: number;
    utilizationPercentage: number;
  }[];
}

function getErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data: unknown = error.response?.data;
    if (typeof data === 'string') return data;
    if (data && typeof data === 'object' && 'detail' in data) return String(data.detail);
    if (data && typeof data === 'object' && 'title' in data) return String(data.title);
    if (data && typeof data === 'object' && 'message' in data) return String(data.message);
  }
  return error instanceof Error ? error.message : 'An unexpected error occurred.';
}

function formatAmount(amount: number): string {
  return amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function KpiCard({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="ha-card rounded-2xl p-5">
      <p className="tx-muted text-xs font-medium uppercase tracking-wide">{label}</p>
      <p className={`mt-3 text-[26px] font-semibold tracking-tight tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}

export default function DonationsDashboard() {
  const { userRole } = useAuth();
  const isCoordinator = userRole === 'Coordinator';
  const isDonor = userRole === 'Donor';
  const [activeTab, setActiveTab] = useState<'campaigns' | 'donations' | 'mine' | 'flagged' | 'transparency'>(
    window.location.pathname === '/transparency' ? 'transparency' : 'campaigns',
  );
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [myDonations, setMyDonations] = useState<Donation[]>([]);
  const [isCampaignModalOpen, setIsCampaignModalOpen] = useState(false);
  const [isExpenditureModalOpen, setIsExpenditureModalOpen] = useState(false);
  const [expenditureCampaignId, setExpenditureCampaignId] = useState<number | null>(null);
  const [expenditureForm, setExpenditureForm] = useState({ category: 'Operations', amount: '', description: '', recipientOrVendor: '' });
  const [campaignForm, setCampaignForm] = useState({
    title: '', description: '', targetAmount: '', raisedAmount: '0',
    startDate: '', endDate: '', status: 'Active',
  });
  const [donationToAllocate, setDonationToAllocate] = useState<Donation | null>(null);
  const [allocationForm, setAllocationForm] = useState({
    allocatedTargetType: 'Shelter', allocatedTargetName: '', allocatedAmount: '',
  });
  const [donationData, setDonationData] = useState<DonationListResponse>({
    donations: [],
    summary: { totalMonetaryAmount: 0, totalSupplyItems: 0, countByStatus: { Pledged: 0, Received: 0, Allocated: 0 } },
  });
  const [form, setForm] = useState<DonationForm>(emptyForm);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [updatingDonationId, setUpdatingDonationId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [transparencyReport, setTransparencyReport] = useState<TransparencyReport | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const loadDonations = useCallback(async (signal?: AbortSignal) => {
    try {
      setErrorMessage(null);
      if (!isCoordinator) return;
      const response = await axiosClient.get<DonationListResponse>('/donations', { signal });
      if (!signal?.aborted) setDonationData(response.data);
    } catch (error: unknown) {
      if (axios.isCancel(error)) return;
      console.error('Unable to load donations:', error);
      setErrorMessage(`Unable to load donations. ${getErrorMessage(error)}`);
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, [isCoordinator]);

  const loadCampaigns = useCallback(async () => {
    try {
      const response = await axiosClient.get<Campaign[]>('/campaigns');
      setCampaigns(response.data);
    } catch (error: unknown) {
      setErrorMessage(`Unable to load campaigns. ${getErrorMessage(error)}`);
    }
  }, []);

  const loadMyDonations = useCallback(async () => {
    if (!isDonor) return;
    try {
      const response = await axiosClient.get<Donation[]>('/donations/my');
      setMyDonations(response.data);
    } catch (error: unknown) {
      setErrorMessage(`Unable to load your donations. ${getErrorMessage(error)}`);
    }
  }, [isDonor]);

  const loadTransparencyReport = useCallback(async () => {
    try {
      const response = await axiosClient.get<TransparencyReport>('/donations/transparency-report');
      setTransparencyReport(response.data);
    } catch (error: unknown) {
      setErrorMessage(`Unable to load transparency report. ${getErrorMessage(error)}`);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadDonations(controller.signal);
    void loadCampaigns();
    void loadMyDonations();
    void loadTransparencyReport();
    return () => controller.abort();
  }, [loadDonations, loadCampaigns, loadMyDonations, loadTransparencyReport]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const payload = {
        donorName: form.donorName.trim(),
        donorEmail: form.donorEmail.trim() || null,
        donationType: form.donationType,
        amount: form.donationType === 'Monetary' ? Number(form.amount) : null,
        itemDescription: form.donationType === 'Supply' ? form.itemDescription.trim() : null,
        quantity: form.donationType === 'Supply' ? Number(form.quantity) : null,
        campaignId: form.campaignId ? Number(form.campaignId) : null,
        category: form.category,
      };
      await axiosClient.post('/donations', payload);
      setForm(emptyForm);
      setSuccessMessage('Donation recorded successfully.');
      await loadDonations();
      await loadCampaigns();
      await loadMyDonations();
    } catch (error: unknown) {
      console.error('Unable to record donation:', error);
      setErrorMessage(`Unable to record donation. ${getErrorMessage(error)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const updateStatus = async (donation: Donation, status: Exclude<DonationStatus, 'Pledged'>) => {
    setUpdatingDonationId(donation.id);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await axiosClient.put(`/donations/${donation.id}/status`, { status });
      setSuccessMessage(`Donation marked ${status.toLowerCase()}.`);
      await loadDonations();
    } catch (error: unknown) {
      console.error(`Unable to update donation ${donation.id}:`, error);
      setErrorMessage(`Unable to update donation status. ${getErrorMessage(error)}`);
    } finally {
      setUpdatingDonationId(null);
    }
  };

  const flagDonation = async (donation: Donation) => {
    setUpdatingDonationId(donation.id);
    setErrorMessage(null);
    try {
      await axiosClient.post(`/donations/${donation.id}/flag`, {
        reason: 'Manually flagged for coordinator review',
      });
      setSuccessMessage('Donation flagged for review.');
      await loadDonations();
    } catch (error: unknown) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setUpdatingDonationId(null);
    }
  };

  const reviewDonation = async (donation: Donation, reviewStatus: 'Cleared' | 'Rejected') => {
    setUpdatingDonationId(donation.id);
    setErrorMessage(null);
    try {
      await axiosClient.post(`/donations/${donation.id}/review`, {
        reviewStatus,
        reviewNotes: reviewNotes[donation.id]?.trim() || null,
      });
      setSuccessMessage(`Donation marked ${reviewStatus.toLowerCase()}.`);
      await loadDonations();
      await loadTransparencyReport();
    } catch (error: unknown) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setUpdatingDonationId(null);
    }
  };

  const createCampaign = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await axiosClient.post('/campaigns', {
        title: campaignForm.title,
        description: campaignForm.description,
        crisisEventId: null,
        targetAmount: Number(campaignForm.targetAmount),
        raisedAmount: Number(campaignForm.raisedAmount),
        startDate: campaignForm.startDate,
        endDate: campaignForm.endDate,
        status: campaignForm.status,
      });
      setIsCampaignModalOpen(false);
      setSuccessMessage('Campaign created successfully.');
      await loadCampaigns();
    } catch (error: unknown) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const recordExpenditure = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!expenditureCampaignId) return;
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await axiosClient.post(`/campaigns/${expenditureCampaignId}/expenditures`, {
        category: expenditureForm.category,
        amount: Number(expenditureForm.amount),
        description: expenditureForm.description,
        recipientOrVendor: expenditureForm.recipientOrVendor,
      });
      setIsExpenditureModalOpen(false);
      setExpenditureCampaignId(null);
      setSuccessMessage('Expenditure recorded successfully.');
      await loadCampaigns();
    } catch (error: unknown) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const submitAllocation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!donationToAllocate) return;
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await axiosClient.post(`/donations/${donationToAllocate.id}/allocate`, {
        allocatedTargetType: allocationForm.allocatedTargetType,
        allocatedTargetName: allocationForm.allocatedTargetName,
        allocatedAmount: allocationForm.allocatedAmount ? Number(allocationForm.allocatedAmount) : null,
      });
      setDonationToAllocate(null);
      setSuccessMessage('Donation allocation recorded.');
      await loadDonations();
    } catch (error: unknown) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const monetaryPledged = donationData.donations
    .filter((donation) => donation.donationType === 'Monetary' && donation.status === 'Pledged')
    .reduce((total, donation) => total + (donation.amount ?? 0), 0);
  const monetaryReceived = donationData.donations
    .filter((donation) => donation.donationType === 'Monetary' && donation.status !== 'Pledged')
    .reduce((total, donation) => total + (donation.amount ?? 0), 0);
  const pendingPledges = donationData.summary.countByStatus.Pledged;

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="donations" />
      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8 backdrop-blur">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Donations</span>
          </div>
          <div className="flex items-center gap-3"><HeaderActions /></div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto p-8">
          <div className="mx-auto max-w-[1400px] space-y-6">
            <div>
              <h1 className="tx-head text-[26px] font-semibold tracking-tight">Donor &amp; Donation Management</h1>
              <p className="tx-muted mt-1 text-sm">Record community contributions and track fulfillment.</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {[
                ['campaigns', 'Campaigns'],
                ...(isCoordinator ? [['donations', 'Donation Records']] : []),
                ...(isCoordinator ? [['flagged', `Flagged for Review (${donationData.donations.filter((donation) => donation.isFlagged && donation.reviewStatus === 'PendingReview').length})`]] : []),
                ...(isDonor ? [['mine', 'My Donations']] : []),
                ['transparency', 'Transparency Report'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key as 'campaigns' | 'donations' | 'mine' | 'flagged' | 'transparency')}
                  className={`rounded-lg px-4 py-2 text-xs font-medium ${
                    activeTab === key ? 'bg-[var(--primary)] text-white' : 'btn-ghost'
                  }`}
                >
                  {label}
                </button>
              ))}
              {isCoordinator && (
                <button type="button" onClick={() => setIsCampaignModalOpen(true)} className="ml-auto rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-medium text-white">
                  + Create Campaign
                </button>
              )}
            </div>

            {errorMessage && (
              <div role="alert" className="rounded-xl border border-red-500/30 bg-[var(--tile-red-bg)] px-4 py-3 text-sm fg-red">
                {errorMessage}
              </div>
            )}
            {successMessage && (
              <div role="status" className="rounded-xl border border-emerald-500/30 bg-[var(--tile-green-bg)] px-4 py-3 text-sm fg-green">
                {successMessage}
              </div>
            )}
            {isLoading && <div role="status" className="ha-card tx-muted rounded-xl px-4 py-3 text-sm">Loading donations...</div>}

            {activeTab === 'campaigns' && (
              <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Active fundraising campaigns">
                {campaigns.map((campaign) => {
                  const progress = campaign.targetAmount > 0
                    ? Math.min(100, (campaign.raisedAmount / campaign.targetAmount) * 100)
                    : 0;
                  return (
                    <article key={campaign.id} className="ha-card rounded-2xl p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--primary)]">Active campaign</p>
                          <h2 className="mt-1 text-sm font-semibold tx-head">{campaign.title}</h2>
                        </div>
                        <span className="ha-pill pill-green rounded-full px-2.5 py-1 text-[11px]">{campaign.status}</span>
                      </div>
                      <p className="mt-3 text-xs leading-relaxed tx-muted">{campaign.description}</p>
                      <div className="mt-4">
                        <div className="flex justify-between text-xs tx-muted">
                          <span>{formatAmount(campaign.raisedAmount)} raised</span>
                          <span>{formatAmount(campaign.targetAmount)} target</span>
                        </div>
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
                          <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${progress}%` }} />
                        </div>
                        <p className="mt-2 text-[11px] tx-faint">
                          Available: {formatAmount(campaign.availableFunds)} · Spent: {formatAmount(campaign.totalExpenditures)}
                        </p>
                      </div>
                      {isCoordinator && (
                        <button
                          type="button"
                          onClick={() => {
                            setExpenditureCampaignId(campaign.id);
                            setIsExpenditureModalOpen(true);
                          }}
                          className="mt-4 rounded-lg border border-[var(--primary)] px-3 py-2 text-xs font-medium text-[var(--primary)]"
                        >
                          Record Expenditure
                        </button>
                      )}
                    </article>
                  );
                })}
              </section>
            )}

            {activeTab === 'transparency' && (
              <section className="space-y-5" aria-label="Transparency report">
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" onClick={() => window.print()} className="btn-ghost rounded-lg px-4 py-2 text-xs font-medium">Print</button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!transparencyReport) return;
                      const rows = [
                        ['Campaign', 'Raised', 'Target', 'Allocated', 'Spent', 'Available', 'Utilization %'],
                        ...transparencyReport.campaigns.map((campaign) => [
                          campaign.title,
                          campaign.raisedAmount,
                          campaign.targetAmount,
                          campaign.allocatedAmount,
                          campaign.totalExpenditure,
                          campaign.availableBalance,
                          campaign.utilizationPercentage,
                        ]),
                      ];
                      const csv = rows.map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n');
                      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
                      const link = document.createElement('a');
                      link.href = url;
                      link.download = 'donation-transparency-report.csv';
                      link.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-medium text-white"
                  >
                    Export CSV
                  </button>
                </div>
                {transparencyReport ? (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                      <KpiCard label="Monetary received" value={formatAmount(transparencyReport.totalMonetaryReceived)} tone="fg-green" />
                      <KpiCard label="Material received" value={transparencyReport.totalMaterialItemsReceived.toLocaleString()} tone="fg-blue" />
                      <KpiCard label="Total allocated" value={formatAmount(transparencyReport.totalAllocated)} tone="fg-amber" />
                      <KpiCard label="Unallocated balance" value={formatAmount(transparencyReport.unallocatedBalance)} tone="fg-orange" />
                    </div>
                    <section className="ha-card rounded-2xl p-5">
                      <h2 className="tx-head text-[15px] font-semibold">Campaign funding and expenditure</h2>
                      <div className="mt-4 grid gap-3 md:grid-cols-2">
                        {transparencyReport.campaigns.map((campaign) => (
                          <article key={campaign.campaignId} className="ha-card rounded-xl border border-[var(--line)] p-4">
                            <p className="text-sm font-semibold tx-head">{campaign.title}</p>
                            <div className="mt-3 grid grid-cols-2 gap-2 text-xs tx-muted">
                              <span>Raised: {formatAmount(campaign.raisedAmount)}</span>
                              <span>Target: {formatAmount(campaign.targetAmount)}</span>
                              <span>Allocated: {formatAmount(campaign.allocatedAmount)}</span>
                              <span>Spent: {formatAmount(campaign.totalExpenditure)}</span>
                              <span>Available: {formatAmount(campaign.availableBalance)}</span>
                              <span>Utilization: {campaign.utilizationPercentage.toFixed(2)}%</span>
                            </div>
                          </article>
                        ))}
                      </div>
                    </section>
                    <section className="ha-card rounded-2xl p-5">
                      <h2 className="tx-head text-[15px] font-semibold">Expenditure by category</h2>
                      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                        {transparencyReport.expenditureByCategory.map((category) => (
                          <div key={category.category} className="ha-card rounded-xl border border-[var(--line)] p-3">
                            <p className="text-xs tx-muted">{category.category}</p>
                            <p className="mt-1 text-lg font-semibold tx-head">{formatAmount(category.amount)}</p>
                          </div>
                        ))}
                        {transparencyReport.expenditureByCategory.length === 0 && (
                          <p className="text-sm tx-muted">No recorded expenditures.</p>
                        )}
                      </div>
                    </section>
                  </>
                ) : (
                  <p className="ha-card rounded-xl p-5 text-sm tx-muted">Loading transparency report...</p>
                )}
              </section>
            )}

            {activeTab === 'flagged' && isCoordinator && (
              <section className="ha-card overflow-hidden rounded-2xl">
                <div className="ha-bb px-6 py-4">
                  <h2 className="tx-head text-[15px] font-semibold">Flagged for Review</h2>
                  <p className="tx-muted mt-1 text-xs">Review suspicious donations and allocations.</p>
                </div>
                <div className="divide-y divide-[var(--line)]">
                  {donationData.donations.filter((donation) => donation.isFlagged).map((donation) => (
                    <article key={donation.id} className="grid gap-4 px-6 py-5 md:grid-cols-[1fr_280px]">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold tx-head">{donation.donorName}</p>
                          <span className="ha-pill pill-red rounded-full px-2.5 py-1 text-[11px]">Flagged</span>
                        </div>
                        <p className="mt-1 text-xs tx-muted">{donation.flagReason || 'Manual review required'}</p>
                        <p className="mt-2 text-xs tx-body">
                          {donation.donationType === 'Monetary'
                            ? formatAmount(donation.amount ?? 0)
                            : `${donation.itemDescription} · ${donation.quantity}`}
                          {donation.allocatedTargetName ? ` · Allocated to ${donation.allocatedTargetName}` : ''}
                        </p>
                        <p className="mt-1 text-[11px] tx-faint">Status: {donation.reviewStatus}</p>
                      </div>
                      <div className="space-y-2">
                        <input
                          value={reviewNotes[donation.id] ?? ''}
                          onChange={(event) => setReviewNotes((current) => ({ ...current, [donation.id]: event.target.value }))}
                          placeholder="Optional review notes"
                          className="ha-card tx-head w-full rounded-lg px-3 py-2 text-xs"
                        />
                        {donation.reviewStatus === 'PendingReview' && (
                          <div className="flex gap-2">
                            <button type="button" disabled={updatingDonationId === donation.id} onClick={() => void reviewDonation(donation, 'Cleared')} className="flex-1 rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-medium fg-green">Clear</button>
                            <button type="button" disabled={updatingDonationId === donation.id} onClick={() => void reviewDonation(donation, 'Rejected')} className="flex-1 rounded-lg border border-red-500/40 px-3 py-2 text-xs font-medium fg-red">Reject</button>
                          </div>
                        )}
                        <button type="button" disabled={updatingDonationId === donation.id} onClick={() => void flagDonation(donation)} className="w-full rounded-lg border border-[var(--line)] px-3 py-2 text-xs tx-muted">Update Manual Flag</button>
                      </div>
                    </article>
                  ))}
                  {donationData.donations.filter((donation) => donation.isFlagged).length === 0 && (
                    <p className="tx-muted px-6 py-12 text-center text-sm">No donations are flagged for review.</p>
                  )}
                </div>
              </section>
            )}

            {activeTab === 'mine' && isDonor && (
              <section className="ha-card overflow-hidden rounded-2xl">
                <div className="ha-bb px-6 py-4">
                  <h2 className="tx-head text-[15px] font-semibold">My Donations</h2>
                  <p className="tx-muted mt-1 text-xs">Track pledges through receipt and allocation.</p>
                </div>
                <div className="divide-y divide-[var(--line)]">
                  {myDonations.map((donation) => (
                    <article key={donation.id} className="grid gap-3 px-6 py-4 md:grid-cols-[1fr_auto]">
                      <div>
                        <p className="text-sm font-semibold tx-head">
                          {donation.donationType === 'Monetary'
                            ? `${formatAmount(donation.amount ?? 0)}`
                            : `${donation.itemDescription} · ${donation.quantity}`}
                        </p>
                        <p className="mt-1 text-xs tx-muted">{donation.category}{donation.campaignId ? ` · Campaign #${donation.campaignId}` : ''}</p>
                        {donation.status === 'Allocated' && (
                          <p className="mt-2 text-xs tx-body">
                            Allocated to {donation.allocatedTargetType}: {donation.allocatedTargetName}
                            {donation.allocatedAmount ? ` · ${formatAmount(donation.allocatedAmount)}` : ''}
                          </p>
                        )}
                      </div>
                      <span className={`ha-pill h-fit rounded-full px-3 py-1 text-[11px] font-medium ${
                        donation.status === 'Pledged' ? 'pill-amber' : donation.status === 'Received' ? 'pill-green' : 'pill-blue'
                      }`}>{donation.status}</span>
                    </article>
                  ))}
                  {myDonations.length === 0 && (
                    <p className="tx-muted px-6 py-12 text-center text-sm">You have not made any donations yet.</p>
                  )}
                </div>
              </section>
            )}

            <section aria-label="Donation summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard label="Total monetary pledged" value={formatAmount(monetaryPledged)} tone="fg-amber" />
              <KpiCard label="Total monetary received" value={formatAmount(monetaryReceived)} tone="fg-green" />
              <KpiCard label="Total supply donations" value={donationData.summary.totalSupplyItems.toLocaleString()} tone="fg-blue" />
              <KpiCard label="Pending pledges" value={pendingPledges.toLocaleString()} tone="fg-orange" />
            </section>

            <section className="ha-card rounded-2xl p-6">
              <div className="mb-5">
                <h2 className="tx-head text-[15px] font-semibold">Record Donation</h2>
                <p className="tx-muted mt-1 text-xs">Anonymous donors may submit a pledge; coordinators manage its status.</p>
              </div>
              <form onSubmit={(event) => void handleSubmit(event)} className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div>
                  <label htmlFor="donor-name" className="tx-muted mb-1.5 block text-xs font-medium">Donor name</label>
                  <input
                    id="donor-name"
                    required
                    maxLength={200}
                    value={form.donorName}
                    onChange={(event) => setForm((current) => ({ ...current, donorName: event.target.value }))}
                    className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                  />
                </div>
                <div>
                  <label htmlFor="donor-email" className="tx-muted mb-1.5 block text-xs font-medium">Email (optional)</label>
                  <input
                    id="donor-email"
                    type="email"
                    maxLength={320}
                    value={form.donorEmail}
                    onChange={(event) => setForm((current) => ({ ...current, donorEmail: event.target.value }))}
                    className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                  />
                </div>
                <div>
                  <label htmlFor="donation-type" className="tx-muted mb-1.5 block text-xs font-medium">Donation type</label>
                  <select
                    id="donation-type"
                    value={form.donationType}
                    onChange={(event) => setForm((current) => ({ ...current, donationType: event.target.value as DonationType }))}
                    className="btn-ghost w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                  >
                    <option value="Monetary">Monetary</option>
                    <option value="Supply">Supply</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="donation-category" className="tx-muted mb-1.5 block text-xs font-medium">Category</label>
                  <select
                    id="donation-category"
                    value={form.category}
                    onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                    className="btn-ghost w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                  >
                    <option>General Relief</option>
                    <option>Food</option>
                    <option>Water</option>
                    <option>Medical</option>
                    <option>Shelter</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="donation-campaign" className="tx-muted mb-1.5 block text-xs font-medium">Campaign (optional)</label>
                  <select
                    id="donation-campaign"
                    value={form.campaignId}
                    onChange={(event) => setForm((current) => ({ ...current, campaignId: event.target.value }))}
                    className="btn-ghost w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                  >
                    <option value="">No campaign</option>
                    {campaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.title}</option>)}
                  </select>
                </div>
                {form.donationType === 'Monetary' ? (
                  <div>
                    <label htmlFor="donation-amount" className="tx-muted mb-1.5 block text-xs font-medium">Amount</label>
                    <input
                      id="donation-amount"
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={form.amount}
                      onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
                      className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label htmlFor="donation-description" className="tx-muted mb-1.5 block text-xs font-medium">Item description</label>
                      <input
                        id="donation-description"
                        required
                        maxLength={500}
                        value={form.itemDescription}
                        onChange={(event) => setForm((current) => ({ ...current, itemDescription: event.target.value }))}
                        className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                      />
                    </div>
                    <div>
                      <label htmlFor="donation-quantity" className="tx-muted mb-1.5 block text-xs font-medium">Quantity</label>
                      <input
                        id="donation-quantity"
                        type="number"
                        min="1"
                        step="1"
                        required
                        value={form.quantity}
                        onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))}
                        className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--primary)]"
                      />
                    </div>
                  </>
                )}
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="w-full rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSaving ? 'Recording...' : 'Record Donation'}
                  </button>
                </div>
              </form>
            </section>

            <section className="ha-card overflow-hidden rounded-2xl">
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <div>
                  <h2 className="tx-head text-[15px] font-semibold">Donation records</h2>
                  <p className="tx-muted mt-1 text-xs">Newest donations appear first.</p>
                </div>
                <span className="ha-card tx-muted rounded-full px-3 py-1 text-xs">
                  {donationData.donations.length.toLocaleString()} records
                </span>
              </div>
              <div className="ops-scroll ha-bt overflow-x-auto">
                <table className="w-full min-w-[900px] text-left">
                  <thead className="ha-thead ha-bb">
                    <tr>
                      {['Donor', 'Donation', 'Status', 'Recorded', 'Actions'].map((heading) => (
                        <th key={heading} scope="col" className="tx-muted px-6 py-3 text-xs font-medium">{heading}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="ha-divide">
                    {donationData.donations.map((donation) => (
                      <tr key={donation.id} className="ha-row">
                        <td className="tx-head px-6 py-4 text-sm">
                          <span className="block font-medium">{donation.donorName}</span>
                          {donation.donorEmail && <span className="tx-muted mt-1 block text-xs">{donation.donorEmail}</span>}
                        </td>
                        <td className="tx-body px-6 py-4 text-sm">
                          <span className="ha-pill pill-blue inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium">
                            {donation.donationType}
                          </span>
                          <span className="tx-head ml-2">
                            {donation.donationType === 'Monetary'
                              ? formatAmount(donation.amount ?? 0)
                              : `${donation.itemDescription ?? 'Supply'} · ${donation.quantity ?? 0}`}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span className={`ha-pill inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${
                            donation.status === 'Pledged' ? 'pill-amber' : donation.status === 'Received' ? 'pill-green' : 'pill-blue'
                          }`}>
                            {donation.status}
                          </span>
                        </td>
                        <td className="tx-muted whitespace-nowrap px-6 py-4 text-xs">{new Date(donation.createdAt).toLocaleString()}</td>
                        <td className="px-6 py-4">
                          {donation.status === 'Pledged' ? (
                            <button
                              type="button"
                              disabled={updatingDonationId === donation.id}
                              onClick={() => void updateStatus(donation, 'Received')}
                              className="rounded-lg bg-[var(--tile-green-fg)] px-3 py-2 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              Mark Received
                            </button>
                          ) : donation.status === 'Received' ? (
                            <button
                              type="button"
                              disabled={updatingDonationId === donation.id}
                              onClick={() => {
                                setDonationToAllocate(donation);
                                setAllocationForm({
                                  allocatedTargetType: 'Shelter',
                                  allocatedTargetName: '',
                                  allocatedAmount: donation.amount ? String(donation.amount) : '',
                                });
                              }}
                              className="rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              Mark Allocated
                            </button>
                          ) : (
                            <span className="tx-faint text-xs">Complete</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!isLoading && !errorMessage && donationData.donations.length === 0 && (
                      <tr><td colSpan={5} className="tx-muted px-6 py-12 text-center text-sm">No donations recorded yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </main>
      {isCampaignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-lg rounded-2xl p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="campaign-modal-heading">
            <h2 id="campaign-modal-heading" className="tx-head text-lg font-semibold">Create Campaign</h2>
            <form onSubmit={(event) => void createCampaign(event)} className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="sm:col-span-2"><span className="tx-muted mb-1 block text-xs">Title</span><input required value={campaignForm.title} onChange={(event) => setCampaignForm((c) => ({ ...c, title: event.target.value }))} className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm" /></label>
              <label className="sm:col-span-2"><span className="tx-muted mb-1 block text-xs">Description</span><textarea required rows={3} value={campaignForm.description} onChange={(event) => setCampaignForm((c) => ({ ...c, description: event.target.value }))} className="ha-card tx-head w-full resize-none rounded-lg px-3 py-2 text-sm" /></label>
              <label><span className="tx-muted mb-1 block text-xs">Target Amount</span><input required type="number" min="0.01" step="0.01" value={campaignForm.targetAmount} onChange={(event) => setCampaignForm((c) => ({ ...c, targetAmount: event.target.value }))} className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm" /></label>
              <label><span className="tx-muted mb-1 block text-xs">Raised Amount</span><input type="number" min="0" step="0.01" value={campaignForm.raisedAmount} onChange={(event) => setCampaignForm((c) => ({ ...c, raisedAmount: event.target.value }))} className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm" /></label>
              <label><span className="tx-muted mb-1 block text-xs">Start Date</span><input required type="datetime-local" value={campaignForm.startDate} onChange={(event) => setCampaignForm((c) => ({ ...c, startDate: event.target.value }))} className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm" /></label>
              <label><span className="tx-muted mb-1 block text-xs">End Date</span><input required type="datetime-local" value={campaignForm.endDate} onChange={(event) => setCampaignForm((c) => ({ ...c, endDate: event.target.value }))} className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm" /></label>
              <label className="sm:col-span-2"><span className="tx-muted mb-1 block text-xs">Status</span><select value={campaignForm.status} onChange={(event) => setCampaignForm((c) => ({ ...c, status: event.target.value }))} className="btn-ghost w-full rounded-lg px-3 py-2 text-sm"><option>Active</option><option>Paused</option><option>Completed</option></select></label>
              <div className="flex justify-end gap-3 sm:col-span-2">
                <button type="button" onClick={() => setIsCampaignModalOpen(false)} className="btn-ghost rounded-lg px-4 py-2 text-sm">Cancel</button>
                <button type="submit" disabled={isSaving} className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm text-white">Create Campaign</button>
              </div>
            </form>
          </section>
        </div>
      )}
      {isExpenditureModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-md rounded-2xl p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="expenditure-heading">
            <h2 id="expenditure-heading" className="tx-head text-lg font-semibold">Record Expenditure</h2>
            <form onSubmit={(event) => void recordExpenditure(event)} className="mt-5 space-y-4">
              <label className="block"><span className="tx-muted mb-1 block text-xs">Category</span><select value={expenditureForm.category} onChange={(event) => setExpenditureForm((c) => ({ ...c, category: event.target.value }))} className="btn-ghost w-full rounded-lg px-3 py-2 text-sm"><option>Food</option><option>Medical</option><option>Shelter</option><option>Logistics</option><option>Operations</option></select></label>
              <label className="block"><span className="tx-muted mb-1 block text-xs">Amount</span><input required type="number" min="0.01" step="0.01" value={expenditureForm.amount} onChange={(event) => setExpenditureForm((c) => ({ ...c, amount: event.target.value }))} className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm" /></label>
              <label className="block"><span className="tx-muted mb-1 block text-xs">Description</span><textarea required rows={3} value={expenditureForm.description} onChange={(event) => setExpenditureForm((c) => ({ ...c, description: event.target.value }))} className="ha-card tx-head w-full resize-none rounded-lg px-3 py-2 text-sm" /></label>
              <label className="block"><span className="tx-muted mb-1 block text-xs">Recipient / Vendor</span><input required value={expenditureForm.recipientOrVendor} onChange={(event) => setExpenditureForm((c) => ({ ...c, recipientOrVendor: event.target.value }))} className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm" /></label>
              <div className="flex justify-end gap-3"><button type="button" onClick={() => setIsExpenditureModalOpen(false)} className="btn-ghost rounded-lg px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={isSaving} className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm text-white">Record</button></div>
            </form>
          </section>
        </div>
      )}
      {donationToAllocate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-md rounded-2xl p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="allocation-heading">
            <h2 id="allocation-heading" className="tx-head text-lg font-semibold">Allocate Donation</h2>
            <form onSubmit={(event) => void submitAllocation(event)} className="mt-5 space-y-4">
              <label className="block"><span className="tx-muted mb-1 block text-xs">Target Type</span><select value={allocationForm.allocatedTargetType} onChange={(event) => setAllocationForm((c) => ({ ...c, allocatedTargetType: event.target.value }))} className="btn-ghost w-full rounded-lg px-3 py-2 text-sm"><option>Shelter</option><option>Inventory</option><option>AssistanceRequest</option><option>Campaign</option></select></label>
              <label className="block"><span className="tx-muted mb-1 block text-xs">Target Shelter / Inventory / Request</span><input required value={allocationForm.allocatedTargetName} onChange={(event) => setAllocationForm((c) => ({ ...c, allocatedTargetName: event.target.value }))} className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm" /></label>
              {donationToAllocate.donationType === 'Monetary' && <label className="block"><span className="tx-muted mb-1 block text-xs">Allocated Amount</span><input required type="number" min="0.01" step="0.01" value={allocationForm.allocatedAmount} onChange={(event) => setAllocationForm((c) => ({ ...c, allocatedAmount: event.target.value }))} className="ha-card tx-head w-full rounded-lg px-3 py-2 text-sm" /></label>}
              <div className="flex justify-end gap-3"><button type="button" onClick={() => setDonationToAllocate(null)} className="btn-ghost rounded-lg px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={isSaving} className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm text-white">Allocate</button></div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
