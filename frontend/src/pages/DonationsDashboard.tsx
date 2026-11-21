import { useCallback, useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import axiosClient from '../api/axiosClient';
import '../context/useTheme';
import HeaderActions from '../components/HeaderActions';
import Sidebar from '../components/Sidebar';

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
}

const emptyForm: DonationForm = {
  donorName: '',
  donorEmail: '',
  donationType: 'Monetary',
  amount: '',
  itemDescription: '',
  quantity: '',
};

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

  const loadDonations = useCallback(async (signal?: AbortSignal) => {
    try {
      setErrorMessage(null);
      const response = await axiosClient.get<DonationListResponse>('/donations', { signal });
      if (!signal?.aborted) setDonationData(response.data);
    } catch (error: unknown) {
      if (axios.isCancel(error)) return;
      console.error('Unable to load donations:', error);
      setErrorMessage(`Unable to load donations. ${getErrorMessage(error)}`);
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadDonations(controller.signal);
    return () => controller.abort();
  }, [loadDonations]);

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
      };
      await axiosClient.post('/donations', payload);
      setForm(emptyForm);
      setSuccessMessage('Donation recorded successfully.');
      await loadDonations();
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
                              onClick={() => void updateStatus(donation, 'Allocated')}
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
    </div>
  );
}
