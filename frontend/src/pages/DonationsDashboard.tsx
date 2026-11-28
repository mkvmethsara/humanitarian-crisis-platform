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

const inputClass =
  'w-full rounded-full border border-[var(--line-btn)] bg-[var(--surface-2)] px-4 py-2.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]';
const textareaClass =
  'w-full resize-none rounded-2xl border border-[var(--line-btn)] bg-[var(--surface-2)] p-3.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]';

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

function KpiCard({
  label,
  value,
  tone,
  glow = 'bg-teal-400/15',
  sub,
}: {
  label: string;
  value: string;
  tone: string;
  glow?: string;
  sub?: string;
}) {
  return (
    <div className="ha-card ha-card-lift relative flex flex-col justify-between overflow-hidden rounded-3xl p-5">
      <div aria-hidden="true" className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl ${glow}`} />
      <p className="relative z-10 text-xs font-medium uppercase tracking-wider tx-muted">{label}</p>
      <p className={`relative z-10 mt-3 text-[26px] font-semibold leading-none tracking-tight tabular-nums ${tone}`}>
        {value}
      </p>
      {sub && <p className="relative z-10 mt-2.5 text-xs tx-muted">{sub}</p>}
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
  const [campaignDateError, setCampaignDateError] = useState<string | null>(null);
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
    if (campaignForm.startDate && campaignForm.endDate &&
        new Date(campaignForm.endDate).getTime() < new Date(campaignForm.startDate).getTime()) {
      setCampaignDateError('End date must be on or after start date.');
      return;
    }

    setCampaignDateError(null);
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
  const pendingFlaggedCount = donationData.donations.filter(
    (donation) => donation.isFlagged && donation.reviewStatus === 'PendingReview',
  ).length;

  const navTabs: Array<{ key: 'campaigns' | 'donations' | 'mine' | 'flagged' | 'transparency'; label: string; count?: number }> = [
    { key: 'campaigns', label: 'Campaigns', count: campaigns.length },
    ...(isCoordinator ? [{ key: 'donations' as const, label: 'Donation Records', count: donationData.donations.length }] : []),
    ...(isCoordinator ? [{ key: 'flagged' as const, label: 'Flagged for Review', count: pendingFlaggedCount }] : []),
    ...(isDonor ? [{ key: 'mine' as const, label: 'My Donations', count: myDonations.length }] : []),
    { key: 'transparency', label: 'Transparency Report' },
  ];

  const campaignStatusPill = (status: Campaign['status']) => {
    if (status === 'Completed') return 'pill-blue';
    if (status === 'Paused') return 'pill-amber';
    return 'pill-green';
  };

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="donations" />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Unified Top Header */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Donations</span>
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
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Donor &amp; donation management</h1>
                <p className="tx-muted mt-1 text-sm">Record community contributions, manage campaigns, and track fulfillment.</p>
              </div>
              {isCoordinator && (
                <button
                  type="button"
                  onClick={() => {
                    setCampaignDateError(null);
                    setIsCampaignModalOpen(true);
                  }}
                  className="btn-teal inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-medium transition-all duration-200"
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M12 4v16m8-8H4" />
                  </svg>
                  Create Campaign
                </button>
              )}
            </div>

            {/* Segmented Pill Tabs */}
            <div className="ha-tabs inline-flex flex-wrap gap-1 rounded-full p-1" role="tablist" aria-label="Donation views">
              {navTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.key}
                  onClick={() => setActiveTab(tab.key)}
                  className={`ha-tab ${activeTab === tab.key ? 'ha-tab-active' : ''} flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-200`}
                >
                  {tab.label}
                  {tab.count !== undefined && (
                    <span className="ha-tab-count rounded-full px-1.5 text-[10px]">{tab.count}</span>
                  )}
                </button>
              ))}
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
            {isLoading && (
              <div role="status" className="ha-card flex items-center gap-3 rounded-2xl px-5 py-3.5 text-sm tx-muted">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" aria-hidden="true" />
                Loading donations...
              </div>
            )}

            {/* Campaigns Tab */}
            {activeTab === 'campaigns' && (
              <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-3" aria-label="Active fundraising campaigns">
                {campaigns.map((campaign) => {
                  const progress = campaign.targetAmount > 0
                    ? Math.min(100, (campaign.raisedAmount / campaign.targetAmount) * 100)
                    : 0;
                  return (
                    <article key={campaign.id} className="ha-card ha-card-lift relative flex flex-col justify-between overflow-hidden rounded-3xl p-6">
                      <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-teal-400/10 blur-2xl" />

                      <div className="relative z-10">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="fg-teal text-[10px] font-medium uppercase tracking-wider">Fundraising campaign</p>
                            <h2 className="tx-head mt-1 text-[15px] font-semibold leading-snug">{campaign.title}</h2>
                          </div>
                          <span className={`ha-pill ${campaignStatusPill(campaign.status)} inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium`}>
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                            {campaign.status}
                          </span>
                        </div>

                        <p className="tx-muted mt-3 text-xs leading-relaxed">{campaign.description}</p>

                        <div className="mt-5">
                          <div className="flex items-baseline justify-between gap-2 text-xs">
                            <span className="tx-head font-semibold tabular-nums">
                              {formatAmount(campaign.raisedAmount)}{' '}
                              <span className="tx-muted font-normal">raised</span>
                            </span>
                            <span className="fg-teal font-medium tabular-nums">{progress.toFixed(0)}%</span>
                          </div>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-400 transition-[width] duration-500"
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                          <div className="mt-1.5 flex justify-between text-[11px] tx-faint tabular-nums">
                            <span>Target: {formatAmount(campaign.targetAmount)}</span>
                          </div>
                        </div>

                        <div className="ha-subcard mt-4 grid grid-cols-2 gap-2 rounded-2xl px-3.5 py-2.5 text-[11px]">
                          <div>
                            <span className="tx-muted block">Available</span>
                            <span className="tx-head font-semibold tabular-nums">{formatAmount(campaign.availableFunds)}</span>
                          </div>
                          <div>
                            <span className="tx-muted block">Spent</span>
                            <span className="tx-strong font-medium tabular-nums">{formatAmount(campaign.totalExpenditures)}</span>
                          </div>
                        </div>
                      </div>

                      {isCoordinator && (
                        <div className="relative z-10 mt-5">
                          <button
                            type="button"
                            onClick={() => {
                              setExpenditureCampaignId(campaign.id);
                              setIsExpenditureModalOpen(true);
                            }}
                            className="ha-pill pill-teal rounded-full px-4 py-1.5 text-xs font-medium transition hover:brightness-110"
                          >
                            Record Expenditure
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>
            )}

            {/* Transparency Report Tab */}
            {activeTab === 'transparency' && (
              <section className="space-y-5" aria-label="Transparency report">
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" onClick={() => window.print()} className="btn-ghost rounded-full px-4 py-2 text-xs font-medium">
                    Print
                  </button>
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
                    className="btn-teal rounded-full px-5 py-2 text-xs font-medium"
                  >
                    Export CSV
                  </button>
                </div>

                {transparencyReport ? (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                      <KpiCard label="Monetary received" value={formatAmount(transparencyReport.totalMonetaryReceived)} tone="fg-teal" glow="bg-teal-400/15" />
                      <KpiCard label="Material received" value={transparencyReport.totalMaterialItemsReceived.toLocaleString()} tone="fg-blue" glow="bg-sky-400/15" />
                      <KpiCard label="Total allocated" value={formatAmount(transparencyReport.totalAllocated)} tone="fg-amber" glow="bg-amber-400/15" />
                      <KpiCard label="Unallocated balance" value={formatAmount(transparencyReport.unallocatedBalance)} tone="fg-orange" glow="bg-orange-400/15" />
                    </div>

                    <section className="ha-card rounded-3xl p-6">
                      <h2 className="tx-head text-[15px] font-semibold">Campaign funding and expenditure</h2>
                      <div className="mt-4 grid gap-3.5 md:grid-cols-2">
                        {transparencyReport.campaigns.map((campaign) => (
                          <article key={campaign.campaignId} className="ha-subcard rounded-2xl p-4">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm font-semibold tx-head">{campaign.title}</p>
                              <span className="ha-pill pill-teal rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums">
                                {campaign.utilizationPercentage.toFixed(1)}% used
                              </span>
                            </div>
                            <div className="mt-3 grid grid-cols-2 gap-2 text-xs tx-muted tabular-nums">
                              <span>Raised: <strong className="tx-head font-medium">{formatAmount(campaign.raisedAmount)}</strong></span>
                              <span>Target: <strong className="tx-head font-medium">{formatAmount(campaign.targetAmount)}</strong></span>
                              <span>Allocated: <strong className="tx-head font-medium">{formatAmount(campaign.allocatedAmount)}</strong></span>
                              <span>Spent: <strong className="tx-head font-medium">{formatAmount(campaign.totalExpenditure)}</strong></span>
                              <span>Available: <strong className="fg-teal font-medium">{formatAmount(campaign.availableBalance)}</strong></span>
                            </div>
                          </article>
                        ))}
                      </div>
                    </section>

                    <section className="ha-card rounded-3xl p-6">
                      <h2 className="tx-head text-[15px] font-semibold">Expenditure by category</h2>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                        {transparencyReport.expenditureByCategory.map((category) => (
                          <div key={category.category} className="ha-subcard rounded-2xl p-4">
                            <p className="text-xs tx-muted">{category.category}</p>
                            <p className="mt-1.5 text-lg font-semibold tabular-nums tx-head">{formatAmount(category.amount)}</p>
                          </div>
                        ))}
                        {transparencyReport.expenditureByCategory.length === 0 && (
                          <p className="text-sm tx-muted">No recorded expenditures.</p>
                        )}
                      </div>
                    </section>
                  </>
                ) : (
                  <p className="ha-card rounded-2xl p-5 text-sm tx-muted">Loading transparency report...</p>
                )}
              </section>
            )}

            {/* Flagged for Review Tab */}
            {activeTab === 'flagged' && isCoordinator && (
              <section className="ha-card overflow-hidden rounded-3xl">
                <div className="ha-bb px-6 py-4">
                  <h2 className="tx-head text-[15px] font-semibold">Flagged for review</h2>
                  <p className="tx-muted mt-0.5 text-xs">Review suspicious donations and allocations.</p>
                </div>
                <div className="space-y-3 p-4">
                  {donationData.donations.filter((donation) => donation.isFlagged).map((donation) => (
                    <article key={donation.id} className="ha-subcard grid gap-4 rounded-2xl p-5 md:grid-cols-[1fr_290px]">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold tx-head">{donation.donorName}</p>
                          <span className="ha-pill pill-red rounded-full px-2.5 py-0.5 text-[11px] font-medium">Flagged</span>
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
                          className={inputClass}
                        />
                        {donation.reviewStatus === 'PendingReview' && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={updatingDonationId === donation.id}
                              onClick={() => void reviewDonation(donation, 'Cleared')}
                              className="ha-pill pill-green flex-1 rounded-full px-3 py-1.5 text-xs font-medium transition hover:brightness-110"
                            >
                              Clear
                            </button>
                            <button
                              type="button"
                              disabled={updatingDonationId === donation.id}
                              onClick={() => void reviewDonation(donation, 'Rejected')}
                              className="btn-red flex-1 rounded-full px-3 py-1.5 text-xs font-medium"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={updatingDonationId === donation.id}
                          onClick={() => void flagDonation(donation)}
                          className="btn-ghost w-full rounded-full px-3 py-1.5 text-xs font-medium"
                        >
                          Update Manual Flag
                        </button>
                      </div>
                    </article>
                  ))}
                  {donationData.donations.filter((donation) => donation.isFlagged).length === 0 && (
                    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                      <div className="tile-teal mb-3 flex h-12 w-12 items-center justify-center rounded-full">
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                        </svg>
                      </div>
                      <p className="tx-head text-sm font-semibold">No flagged donations</p>
                      <p className="tx-muted mt-1 text-xs">All donation records are clear of review flags.</p>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Donor My Donations Tab */}
            {activeTab === 'mine' && isDonor && (
              <section className="ha-card overflow-hidden rounded-3xl">
                <div className="ha-bb px-6 py-4">
                  <h2 className="tx-head text-[15px] font-semibold">My donations</h2>
                  <p className="tx-muted mt-0.5 text-xs">Track pledges through receipt and allocation.</p>
                </div>
                <div className="space-y-2.5 p-4">
                  {myDonations.map((donation) => (
                    <article key={donation.id} className="ha-subcard flex flex-wrap items-start justify-between gap-3 rounded-2xl px-5 py-4">
                      <div>
                        <p className="text-sm font-semibold tx-head tabular-nums">
                          {donation.donationType === 'Monetary'
                            ? formatAmount(donation.amount ?? 0)
                            : `${donation.itemDescription} · ${donation.quantity}`}
                        </p>
                        <p className="mt-1 text-xs tx-muted">
                          {donation.category}{donation.campaignId ? ` · Campaign #${donation.campaignId}` : ''}
                        </p>
                        {donation.status === 'Allocated' && (
                          <p className="mt-2 text-xs tx-body">
                            Allocated to {donation.allocatedTargetType}: {donation.allocatedTargetName}
                            {donation.allocatedAmount ? ` · ${formatAmount(donation.allocatedAmount)}` : ''}
                          </p>
                        )}
                      </div>
                      <span className={`ha-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium ${
                        donation.status === 'Pledged' ? 'pill-amber' : donation.status === 'Received' ? 'pill-green' : 'pill-blue'
                      }`}>
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                        {donation.status}
                      </span>
                    </article>
                  ))}
                  {myDonations.length === 0 && (
                    <p className="tx-muted px-6 py-10 text-center text-sm">You have not made any donations yet.</p>
                  )}
                </div>
              </section>
            )}

            {/* Donation Summary KPIs */}
            <section aria-label="Donation summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard label="Total monetary pledged" value={formatAmount(monetaryPledged)} tone="fg-amber" glow="bg-amber-400/15" />
              <KpiCard label="Total monetary received" value={formatAmount(monetaryReceived)} tone="fg-teal" glow="bg-teal-400/15" />
              <KpiCard label="Total supply donations" value={donationData.summary.totalSupplyItems.toLocaleString()} tone="fg-blue" glow="bg-sky-400/15" />
              <KpiCard label="Pending pledges" value={pendingPledges.toLocaleString()} tone="fg-orange" glow="bg-orange-400/15" />
            </section>

            {/* Record Donation Form */}
            <section className="ha-card rounded-3xl p-6">
              <div className="ha-bb mb-5 pb-4">
                <h2 className="tx-head text-[15px] font-semibold">Record donation</h2>
                <p className="tx-muted mt-0.5 text-xs">Anonymous donors may submit a pledge; coordinators manage its status.</p>
              </div>
              <form onSubmit={(event) => void handleSubmit(event)} className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div>
                  <label htmlFor="donor-name" className="tx-muted mb-1.5 block text-xs font-medium">Donor name</label>
                  <input
                    id="donor-name"
                    required
                    maxLength={200}
                    placeholder="Full name or organisation"
                    value={form.donorName}
                    onChange={(event) => setForm((current) => ({ ...current, donorName: event.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="donor-email" className="tx-muted mb-1.5 block text-xs font-medium">Email (optional)</label>
                  <input
                    id="donor-email"
                    type="email"
                    maxLength={320}
                    placeholder="donor@example.com"
                    value={form.donorEmail}
                    onChange={(event) => setForm((current) => ({ ...current, donorEmail: event.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="donation-type" className="tx-muted mb-1.5 block text-xs font-medium">Donation type</label>
                  <select
                    id="donation-type"
                    value={form.donationType}
                    onChange={(event) => setForm((current) => ({ ...current, donationType: event.target.value as DonationType }))}
                    className={inputClass}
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
                    className={inputClass}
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
                    className={inputClass}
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
                      placeholder="0.00"
                      value={form.amount}
                      onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
                      className={inputClass}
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
                        placeholder="e.g. Bottled Water Packs"
                        value={form.itemDescription}
                        onChange={(event) => setForm((current) => ({ ...current, itemDescription: event.target.value }))}
                        className={inputClass}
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
                        placeholder="1"
                        value={form.quantity}
                        onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))}
                        className={inputClass}
                      />
                    </div>
                  </>
                )}

                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="btn-teal w-full rounded-full px-5 py-2.5 text-sm font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSaving ? 'Recording...' : 'Record Donation'}
                  </button>
                </div>
              </form>
            </section>

            {/* Donation Records Table */}
            <section className="ha-card overflow-hidden rounded-3xl">
              <div className="ha-bb flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <div>
                  <h2 className="tx-head text-[15px] font-semibold">Donation records</h2>
                  <p className="tx-muted mt-0.5 text-xs">Newest donations appear first.</p>
                </div>
                <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                  {donationData.donations.length.toLocaleString()} records
                </span>
              </div>

              <div className="ops-scroll overflow-x-auto">
                <table className="w-full min-w-[880px] text-left">
                  <thead className="ha-thead">
                    <tr>
                      {['Donor', 'Donation', 'Status', 'Recorded', 'Actions'].map((heading) => (
                        <th
                          key={heading}
                          scope="col"
                          className={`tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider ${heading === 'Actions' ? 'text-right' : ''}`}
                        >
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="ha-divide">
                    {donationData.donations.map((donation) => (
                      <tr key={donation.id} className="ha-row transition-colors duration-150">
                        <td className="tx-head px-6 py-4 text-sm">
                          <span className="block font-medium">{donation.donorName}</span>
                          {donation.donorEmail && <span className="tx-muted mt-0.5 block text-xs">{donation.donorEmail}</span>}
                        </td>
                        <td className="tx-body px-6 py-4 text-sm">
                          <span className="ha-pill pill-teal inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                            {donation.donationType}
                          </span>
                          <span className="tx-head ml-2 font-medium tabular-nums">
                            {donation.donationType === 'Monetary'
                              ? formatAmount(donation.amount ?? 0)
                              : `${donation.itemDescription ?? 'Supply'} · ${donation.quantity ?? 0}`}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span className={`ha-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                            donation.status === 'Pledged' ? 'pill-amber' : donation.status === 'Received' ? 'pill-green' : 'pill-blue'
                          }`}>
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                            {donation.status}
                          </span>
                        </td>
                        <td className="tx-muted whitespace-nowrap px-6 py-4 text-xs">
                          {new Date(donation.createdAt).toLocaleString()}
                        </td>
                        <td className="px-6 py-4 text-right">
                          {donation.status === 'Pledged' ? (
                            <button
                              type="button"
                              disabled={updatingDonationId === donation.id}
                              onClick={() => void updateStatus(donation, 'Received')}
                              className="ha-pill pill-green rounded-full px-3.5 py-1.5 text-xs font-medium transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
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
                              className="btn-teal rounded-full px-3.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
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
                      <tr>
                        <td colSpan={5} className="tx-muted px-6 py-12 text-center text-sm">
                          No donations recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Create Campaign Modal */}
      {isCampaignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-lg rounded-3xl p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="campaign-modal-heading">
            <div className="ha-bb flex items-center justify-between pb-4">
              <h2 id="campaign-modal-heading" className="tx-head text-lg font-semibold">Create campaign</h2>
              <button type="button" onClick={() => {
                setCampaignDateError(null);
                setIsCampaignModalOpen(false);
              }} className="btn-ghost rounded-full px-3 py-1 text-xs">
                Close
              </button>
            </div>
            <form onSubmit={(event) => void createCampaign(event)} className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="sm:col-span-2">
                <span className="tx-muted mb-1.5 block text-xs font-medium">Title</span>
                <input required value={campaignForm.title} onChange={(event) => setCampaignForm((c) => ({ ...c, title: event.target.value }))} className={inputClass} />
              </label>
              <label className="sm:col-span-2">
                <span className="tx-muted mb-1.5 block text-xs font-medium">Description</span>
                <textarea required rows={3} value={campaignForm.description} onChange={(event) => setCampaignForm((c) => ({ ...c, description: event.target.value }))} className={textareaClass} />
              </label>
              <label>
                <span className="tx-muted mb-1.5 block text-xs font-medium">Target Amount</span>
                <input required type="number" min="0.01" step="0.01" value={campaignForm.targetAmount} onChange={(event) => setCampaignForm((c) => ({ ...c, targetAmount: event.target.value }))} className={inputClass} />
              </label>
              <label>
                <span className="tx-muted mb-1.5 block text-xs font-medium">Raised Amount</span>
                <input type="number" min="0" step="0.01" value={campaignForm.raisedAmount} onChange={(event) => setCampaignForm((c) => ({ ...c, raisedAmount: event.target.value }))} className={inputClass} />
              </label>
              <label>
                <span className="tx-muted mb-1.5 block text-xs font-medium">Start Date</span>
                <input required type="datetime-local" value={campaignForm.startDate} onChange={(event) => setCampaignForm((c) => ({ ...c, startDate: event.target.value }))} className={inputClass} />
              </label>
              <label>
                <span className="tx-muted mb-1.5 block text-xs font-medium">End Date</span>
                <input required type="datetime-local" value={campaignForm.endDate} onChange={(event) => setCampaignForm((c) => ({ ...c, endDate: event.target.value }))} className={inputClass} />
              </label>
              {campaignDateError && (
                <div role="alert" className="ha-pill pill-red rounded-2xl px-4 py-3 text-xs font-medium sm:col-span-2">
                  {campaignDateError}
                </div>
              )}
              <label className="sm:col-span-2">
                <span className="tx-muted mb-1.5 block text-xs font-medium">Status</span>
                <select value={campaignForm.status} onChange={(event) => setCampaignForm((c) => ({ ...c, status: event.target.value }))} className={inputClass}>
                  <option>Active</option>
                  <option>Paused</option>
                  <option>Completed</option>
                </select>
              </label>
              <div className="ha-bt flex justify-end gap-2 pt-4 sm:col-span-2">
                <button type="button" onClick={() => {
                  setCampaignDateError(null);
                  setIsCampaignModalOpen(false);
                }} className="btn-ghost rounded-full px-4 py-2 text-xs font-medium">Cancel</button>
                <button type="submit" disabled={isSaving} className="btn-teal rounded-full px-5 py-2 text-xs font-medium">Create Campaign</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Record Expenditure Modal */}
      {isExpenditureModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-md rounded-3xl p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="expenditure-heading">
            <div className="ha-bb flex items-center justify-between pb-4">
              <h2 id="expenditure-heading" className="tx-head text-lg font-semibold">Record expenditure</h2>
              <button type="button" onClick={() => setIsExpenditureModalOpen(false)} className="btn-ghost rounded-full px-3 py-1 text-xs">
                Close
              </button>
            </div>
            <form onSubmit={(event) => void recordExpenditure(event)} className="mt-5 space-y-4">
              <label className="block">
                <span className="tx-muted mb-1.5 block text-xs font-medium">Category</span>
                <select value={expenditureForm.category} onChange={(event) => setExpenditureForm((c) => ({ ...c, category: event.target.value }))} className={inputClass}>
                  <option>Food</option>
                  <option>Medical</option>
                  <option>Shelter</option>
                  <option>Logistics</option>
                  <option>Operations</option>
                </select>
              </label>
              <label className="block">
                <span className="tx-muted mb-1.5 block text-xs font-medium">Amount</span>
                <input required type="number" min="0.01" step="0.01" value={expenditureForm.amount} onChange={(event) => setExpenditureForm((c) => ({ ...c, amount: event.target.value }))} className={inputClass} />
              </label>
              <label className="block">
                <span className="tx-muted mb-1.5 block text-xs font-medium">Description</span>
                <textarea required rows={3} value={expenditureForm.description} onChange={(event) => setExpenditureForm((c) => ({ ...c, description: event.target.value }))} className={textareaClass} />
              </label>
              <label className="block">
                <span className="tx-muted mb-1.5 block text-xs font-medium">Recipient / Vendor</span>
                <input required value={expenditureForm.recipientOrVendor} onChange={(event) => setExpenditureForm((c) => ({ ...c, recipientOrVendor: event.target.value }))} className={inputClass} />
              </label>
              <div className="ha-bt flex justify-end gap-2 pt-4">
                <button type="button" onClick={() => setIsExpenditureModalOpen(false)} className="btn-ghost rounded-full px-4 py-2 text-xs font-medium">Cancel</button>
                <button type="submit" disabled={isSaving} className="btn-teal rounded-full px-5 py-2 text-xs font-medium">Record</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Allocate Donation Modal */}
      {donationToAllocate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-md rounded-3xl p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="allocation-heading">
            <div className="ha-bb flex items-center justify-between pb-4">
              <h2 id="allocation-heading" className="tx-head text-lg font-semibold">Allocate donation</h2>
              <button type="button" onClick={() => setDonationToAllocate(null)} className="btn-ghost rounded-full px-3 py-1 text-xs">
                Close
              </button>
            </div>
            <form onSubmit={(event) => void submitAllocation(event)} className="mt-5 space-y-4">
              <label className="block">
                <span className="tx-muted mb-1.5 block text-xs font-medium">Target Type</span>
                <select value={allocationForm.allocatedTargetType} onChange={(event) => setAllocationForm((c) => ({ ...c, allocatedTargetType: event.target.value }))} className={inputClass}>
                  <option>Shelter</option>
                  <option>Inventory</option>
                  <option>AssistanceRequest</option>
                  <option>Campaign</option>
                </select>
              </label>
              <label className="block">
                <span className="tx-muted mb-1.5 block text-xs font-medium">Target Shelter / Inventory / Request</span>
                <input required value={allocationForm.allocatedTargetName} onChange={(event) => setAllocationForm((c) => ({ ...c, allocatedTargetName: event.target.value }))} className={inputClass} />
              </label>
              {donationToAllocate.donationType === 'Monetary' && (
                <label className="block">
                  <span className="tx-muted mb-1.5 block text-xs font-medium">Allocated Amount</span>
                  <input required type="number" min="0.01" step="0.01" value={allocationForm.allocatedAmount} onChange={(event) => setAllocationForm((c) => ({ ...c, allocatedAmount: event.target.value }))} className={inputClass} />
                </label>
              )}
              <div className="ha-bt flex justify-end gap-2 pt-4">
                <button type="button" onClick={() => setDonationToAllocate(null)} className="btn-ghost rounded-full px-4 py-2 text-xs font-medium">Cancel</button>
                <button type="submit" disabled={isSaving} className="btn-teal rounded-full px-5 py-2 text-xs font-medium">Allocate</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}