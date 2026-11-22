import { useEffect, useState } from 'react';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import axiosClient from '../api/axiosClient';
import '../context/useTheme';

interface InventoryItem {
  id: string;
  name: string;
  category: 'Food' | 'Water' | 'Medical' | 'Vehicles' | 'Shelter Supplies' | 'Specialist Equipment';
  quantity: number;
  allocatedQuantity: number;
  available: number;
  unit: string;
  minimumThreshold: number;
  status: 'In Stock' | 'Low Stock' | 'Depleted';
  location: string;
}

interface ResourceTransaction {
  id: number;
  inventoryItemId: string;
  assistanceRequestId: string | null;
  transactionType: string;
  quantityChanged: number;
  performedBy: string;
  notes: string | null;
  createdAt: string;
}

interface ToastNotification {
  type: 'success' | 'error';
  message: string;
}

export default function InventoryDashboard() {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingResupplyIds, setPendingResupplyIds] = useState<string[]>([]);
  const [toast, setToast] = useState<ToastNotification | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [ledgerItem, setLedgerItem] = useState<InventoryItem | null>(null);
  const [ledgerEntries, setLedgerEntries] = useState<ResourceTransaction[]>([]);
  const [isLedgerLoading, setIsLedgerLoading] = useState(false);
  const [partnerItem, setPartnerItem] = useState<InventoryItem | null>(null);
  const [partnerName, setPartnerName] = useState('');
  const [partnerNotes, setPartnerNotes] = useState('');
  const [allocateItem, setAllocateItem] = useState<InventoryItem | null>(null);
  const [allocateQuantity, setAllocateQuantity] = useState('');
  const [allocateNotes, setAllocateNotes] = useState('');
  const [allocateError, setAllocateError] = useState<string | null>(null);
  const [isAllocating, setIsAllocating] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    category: 'Medical' as InventoryItem['category'],
    quantity: '',
    minimumThreshold: '',
    location: '',
    unit: 'units',
  });

  const refreshInventory = async () => {
    try {
      const response = await axiosClient.get<InventoryItem[]>('/Inventory');
      setInventory(response.data);
      setErrorMessage(null);
    } catch (error: unknown) {
      console.error('Unable to load inventory:', error);
      setErrorMessage('Unable to load inventory. Please try again later.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let isMounted = true;

    const loadInventory = async () => {
      try {
        const response = await axiosClient.get<InventoryItem[]>('/Inventory');
        if (isMounted) {
          setInventory(response.data);
          setErrorMessage(null);
        }
      } catch (error: unknown) {
        console.error('Unable to load inventory:', error);
        if (isMounted) {
          setErrorMessage('Unable to load inventory. Please try again later.');
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    void loadInventory();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) {
      return;
    }

    const timer = window.setTimeout(() => {
      setToast(null);
    }, 4000);

    return () => {
      window.clearTimeout(timer);
    };
  }, [toast]);

  const lowStockCount = inventory.filter((item) => item.status === 'Low Stock').length;
  const depletedCount = inventory.filter((item) => item.status === 'Depleted').length;
  const criticalItems = [...inventory]
    .filter((item) => item.status === 'Low Stock' || item.status === 'Depleted')
    .sort((a, b) => a.available - b.available)
    .slice(0, 3);
  const filteredInventory = inventory.filter((item) =>
    item.name.toLowerCase().includes(searchQuery.toLowerCase())
    || item.location.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const requestResupply = async (itemId: string) => {
    if (pendingResupplyIds.includes(itemId)) {
      return;
    }

    setPendingResupplyIds((currentIds) => [...currentIds, itemId]);

    try {
      const response = await axiosClient.post<InventoryItem>(
        `/Inventory/${encodeURIComponent(itemId)}/resupply`,
      );
      setInventory((currentInventory) =>
        currentInventory.map((item) => (item.id === itemId ? response.data : item)),
      );
      setToast({
        type: 'success',
        message: `Resupply completed for ${response.data.name} (Stock: ${response.data.quantity}).`,
      });
    } catch (error: unknown) {
      console.error('Unable to request inventory resupply:', error);
      setToast({
        type: 'error',
        message: 'Unable to request resupply. Please try again.',
      });
    } finally {
      setPendingResupplyIds((currentIds) => currentIds.filter((id) => id !== itemId));
    }
  };

  const openAllocateModal = (item: InventoryItem) => {
    setAllocateItem(item);
    setAllocateQuantity('');
    setAllocateNotes('');
    setAllocateError(null);
  };

  const closeAllocateModal = () => {
    if (isAllocating) return;
    setAllocateItem(null);
    setAllocateQuantity('');
    setAllocateNotes('');
    setAllocateError(null);
  };

  const submitAllocation = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!allocateItem) return;

    const quantity = Number(allocateQuantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setAllocateError('Requested quantity must be greater than zero.');
      return;
    }

    setIsAllocating(true);
    setAllocateError(null);
    try {
      await axiosClient.post<InventoryItem>(
        `/Inventory/${encodeURIComponent(allocateItem.id)}/allocate`,
        { quantity, notes: allocateNotes.trim() || null },
      );
      await refreshInventory();
      setAllocateItem(null);
      setAllocateQuantity('');
      setAllocateNotes('');
      setToast({
        type: 'success',
        message: `Allocation completed for ${allocateItem.name}.`,
      });
    } catch (error: unknown) {
      console.error('Unable to allocate inventory:', error);
      const responseData = (error as {
        response?: {
          status?: number;
          data?: unknown;
        };
      }).response?.data;
      let message = 'Unable to allocate inventory. Please try again.';

      if (typeof responseData === 'string' && responseData.trim()) {
        message = responseData;
      } else if (responseData && typeof responseData === 'object') {
        const responseObject = responseData as {
          message?: unknown;
          detail?: unknown;
          title?: unknown;
        };
        if (typeof responseObject.message === 'string') message = responseObject.message;
        else if (typeof responseObject.detail === 'string') message = responseObject.detail;
        else if (typeof responseObject.title === 'string') message = responseObject.title;
      }

      setAllocateError(message);
    } finally {
      setIsAllocating(false);
    }
  };

  const handleFormChange = (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = event.target;
    setFormData((currentFormData) => ({
      ...currentFormData,
      [name]: name === 'category' ? value as InventoryItem['category'] : value,
    }));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const quantity = Number(formData.quantity);
    const minimumThreshold = Number(formData.minimumThreshold);

    if (!formData.name.trim() || !formData.location.trim() || !Number.isFinite(quantity) || !Number.isFinite(minimumThreshold)) {
      return;
    }

    const status: InventoryItem['status'] =
      quantity === 0 ? 'Depleted' : quantity < minimumThreshold ? 'Low Stock' : 'In Stock';

    try {
      const response = await axiosClient.post<InventoryItem>('/Inventory', {
        ...formData,
        quantity,
        minimumThreshold,
        status,
        name: formData.name.trim(),
        location: formData.location.trim(),
      });
      setInventory((currentInventory) => [...currentInventory, response.data]);
      setFormData({ name: '', category: 'Medical', quantity: '', minimumThreshold: '', location: '', unit: 'units' });
      setIsAddModalOpen(false);
      setErrorMessage(null);
    } catch (error: unknown) {
      console.error('Unable to register inventory asset:', error);
      setErrorMessage('Unable to register asset. Please try again.');
    }
  };

  const openLedger = async (item: InventoryItem) => {
    setLedgerItem(item);
    setLedgerEntries([]);
    setIsLedgerLoading(true);
    try {
      const response = await axiosClient.get<ResourceTransaction[]>(
        `/Inventory/${encodeURIComponent(item.id)}/history`,
      );
      setLedgerEntries(response.data);
    } catch (error: unknown) {
      console.error('Unable to load resource ledger:', error);
      setToast({ type: 'error', message: 'Unable to load resource ledger.' });
    } finally {
      setIsLedgerLoading(false);
    }
  };

  const requestPartnerAssistance = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!partnerItem || !partnerName.trim()) return;
    try {
      await axiosClient.post(
        `/Inventory/${encodeURIComponent(partnerItem.id)}/request-partner-assistance`,
        {
          partnerOrganizationName: partnerName.trim(),
          partnerOrganizationId: null,
          notes: partnerNotes.trim() || null,
        },
      );
      setToast({ type: 'success', message: `Partner assistance requested for ${partnerItem.name}.` });
      setPartnerItem(null);
      setPartnerName('');
      setPartnerNotes('');
    } catch (error: unknown) {
      console.error('Unable to request partner assistance:', error);
      setToast({ type: 'error', message: 'Unable to request partner assistance.' });
    }
  };

  const closeAssetModal = () => {
    setIsAddModalOpen(false);
    setFormData({ name: '', category: 'Medical', quantity: '', minimumThreshold: '', location: '', unit: 'units' });
  };

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="inventory" />
      <main className="relative flex flex-1 flex-col overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_70%,transparent_100%)]"
          aria-hidden="true"
        ></div>

        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8 backdrop-blur">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Logistics &amp; Resources</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="ha-card tx-body flex items-center gap-2 rounded-full px-3 py-1.5 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              System connected
            </span>
            <HeaderActions />
          </div>
        </header>

        <div className="ops-scroll flex-1 overflow-auto p-8">
          <div className="mx-auto max-w-[1400px] space-y-6">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-[var(--primary)]">
                {'// Theater: Western Province'}
              </p>
              <h1 className="mt-2 text-[26px] font-semibold tracking-tight tx-head">Inventory &amp; Resources</h1>
              <p className="mt-1 text-sm tx-muted">
                Tactical supply visibility across the active humanitarian response grid.
              </p>
            </div>

            <section className="grid gap-4 md:grid-cols-3" aria-label="Inventory telemetry">
              <div className="ha-card flex flex-col justify-center rounded-2xl p-5">
                <div className="flex justify-between items-center text-xs font-medium uppercase tracking-wide tx-muted">
                  <span>Total Unique Assets</span>
                </div>
                <div className="mt-2 text-[28px] font-bold tracking-tight tabular-nums tx-head">
                  {inventory.length}
                </div>
              </div>
              
              <div className="ha-card flex flex-col justify-center rounded-2xl p-5">
                <div className="flex justify-between items-center text-xs font-medium uppercase tracking-wide tx-muted">
                  <span>Critical Low Stock</span>
                </div>
                <div className="mt-2 text-[28px] font-bold tracking-tight tabular-nums text-amber-500">
                  {lowStockCount}
                </div>
              </div>
              
              <div className="ha-card flex flex-col justify-center rounded-2xl p-5">
                <div className="flex justify-between items-center text-xs font-medium uppercase tracking-wide tx-muted">
                  <span>Depleted Resources</span>
                </div>
                <div className="mt-2 text-[28px] font-bold tracking-tight tabular-nums text-red-500">
                  {depletedCount}
                </div>
              </div>
            </section>

            <section className="ha-card flex flex-col gap-4 rounded-2xl border-l-4 border-l-red-500 bg-[var(--tile-red-bg)] p-5 sm:flex-row sm:items-center sm:justify-between" aria-label="Critical inventory alert">
              <div className="flex items-start gap-3">
                <span className="mt-1.5 flex h-2 w-2 flex-shrink-0 rounded-full bg-red-500" aria-hidden="true"></span>
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-wider text-red-500">Critical shortage</p>
                  {criticalItems.length > 0 ? (
                    <>
                      <h2 className="mt-1 text-sm font-semibold tx-head">
                        {criticalItems.map((item) => `${item.name} — ${item.location}`).join(' · ')}
                      </h2>
                      <p className="mt-1 text-[11px] font-medium tx-muted">
                        Available: {criticalItems.map((item) => `${item.available} ${item.unit}`).join(' · ')}
                      </p>
                    </>
                  ) : (
                    <>
                      <h2 className="mt-1 text-sm font-semibold tx-head">No critical shortages detected</h2>
                      <p className="mt-1 text-[11px] font-medium tx-muted">All resources meet their minimum thresholds.</p>
                    </>
                  )}
                </div>
              </div>
              {criticalItems[0] ? (
                <button
                  type="button"
                  onClick={() => setPartnerItem(criticalItems[0])}
                  className="whitespace-nowrap rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-2 text-xs font-medium uppercase tracking-wide text-red-500 transition-colors hover:bg-red-500/20"
                >
                  Request Partner Assistance
                </button>
              ) : null}
            </section>

            <section className="ha-card overflow-hidden rounded-2xl" aria-labelledby="inventory-table-heading">
              <div className="flex flex-col gap-4 ha-bb px-6 py-5 sm:flex-row sm:items-center sm:justify-between bg-[var(--surface-2)]">
                <div>
                  <h2 id="inventory-table-heading" className="text-[15px] font-semibold tx-head">Logistics Data</h2>
                  <p className="mt-0.5 text-xs tx-muted">Live resource allocation register</p>
                </div>
                <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                  <label className="relative block w-full sm:w-72">
                    <span className="sr-only">Filter inventory</span>
                    <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 tx-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <circle cx="11" cy="11" r="7"></circle>
                      <path d="m20 20-4-4"></path>
                    </svg>
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="Filter resources..."
                      className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] py-2.5 pl-10 pr-4 text-sm tx-head outline-none transition-colors placeholder:tx-faint focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsAddModalOpen(true)}
                    className="flex items-center justify-center rounded-lg bg-[var(--primary)] px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-white shadow-sm transition-colors hover:bg-[var(--primary-hover)]"
                  >
                    + Register Asset
                  </button>
                </div>
              </div>
              
              <div className="ops-scroll overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="ha-bb ha-thead">
                    <tr>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Resource</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Category</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Total</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Allocated</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Available</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Min Threshold</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Status</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Location</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="ha-divide">
                    {isLoading ? (
                      <tr>
                        <td colSpan={9} className="px-6 py-10 text-center text-sm tx-faint">
                          Loading inventory...
                        </td>
                      </tr>
                    ) : errorMessage ? (
                      <tr>
                        <td colSpan={9} className="px-6 py-10 text-center text-sm text-red-500">
                          {errorMessage}
                        </td>
                      </tr>
                    ) : filteredInventory.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-6 py-10 text-center text-sm tx-faint">
                          No inventory assets found.
                        </td>
                      </tr>
                    ) : (filteredInventory.map((item) => {
                      const isPending = pendingResupplyIds.includes(item.id);
                      const isStocked = item.status === 'In Stock';
                      
                      let pillClass = 'pill-green';
                      if (item.status === 'Depleted') pillClass = 'pill-red';
                      else if (item.status === 'Low Stock') pillClass = 'pill-amber';

                      let dotClass = 'bg-emerald-500';
                      if (item.status === 'Depleted') dotClass = 'bg-red-500';
                      else if (item.status === 'Low Stock') dotClass = 'bg-amber-500';

                      return (
                        <tr key={item.id} className="ha-row transition-colors group">
                          <td className="whitespace-nowrap px-6 py-4">
                            <div className="font-semibold tx-head group-hover:text-[var(--primary)] transition-colors">{item.name}</div>
                            <div className="mt-1 text-[11px] font-mono tx-muted">{item.id}</div>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-xs tx-muted">{item.category}</td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm font-semibold tx-head">{item.quantity} {item.unit}</td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm font-semibold tx-head">{item.allocatedQuantity ?? 0} {item.unit}</td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm font-semibold tx-head">{item.available ?? Math.max(0, item.quantity - (item.allocatedQuantity ?? 0))} {item.unit}</td>
                          <td className="whitespace-nowrap px-6 py-4 text-xs tx-muted">{item.minimumThreshold}</td>
                          <td className="whitespace-nowrap px-6 py-4">
                            <span className={`ha-pill ${pillClass} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true"></span>
                              {item.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm tx-body">{item.location}</td>
                          <td className="whitespace-nowrap px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-3">
                              <button
                                type="button"
                                onClick={() => openAllocateModal(item)}
                                className="text-xs font-semibold uppercase tracking-wide text-[var(--primary)] transition-colors hover:text-[var(--primary-hover)]"
                              >
                                Allocate
                              </button>
                              <button
                                type="button"
                                onClick={() => void openLedger(item)}
                                className="text-xs font-semibold uppercase tracking-wide tx-muted transition-colors hover:text-[var(--primary)]"
                              >
                                View Ledger
                              </button>
                              <button
                                type="button"
                                onClick={() => requestResupply(item.id)}
                                disabled={isPending || isStocked}
                                className="inline-flex items-center justify-end gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--primary)] transition-colors hover:text-[var(--primary-hover)] disabled:cursor-not-allowed disabled:text-[var(--tx-faint)]"
                              >
                                {isPending && (
                                  <span
                                    className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                                    aria-hidden="true"
                                  />
                                )}
                                {isPending ? 'Requesting...' : isStocked ? 'In Stock' : 'Request Resupply'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </main>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`ha-card fixed bottom-6 right-6 z-50 flex items-center gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-xl transition-all ${
            toast.type === 'success'
              ? 'border-emerald-500/40 text-emerald-500'
              : 'border-red-500/40 text-red-500'
          }`}
        >
          <span
            className={`h-2 w-2 flex-shrink-0 rounded-full ${
              toast.type === 'success' ? 'bg-emerald-500' : 'bg-red-500'
            }`}
            aria-hidden="true"
          />
          <span className="tx-head">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-2 rounded p-1 tx-muted transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--tx-head)]"
            aria-label="Dismiss notification"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}
      
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-xl rounded-2xl shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="register-asset-heading">
            <div className="flex items-center justify-between ha-bb px-6 py-5">
              <h2 id="register-asset-heading" className="text-[15px] font-semibold tx-head">Register Incoming Asset</h2>
              <button type="button" onClick={closeAssetModal} className="rounded-lg p-1.5 tx-muted transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--tx-head)]" aria-label="Close modal">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
            
            <form onSubmit={handleSubmit} className="space-y-5 p-6">
              <label className="block">
                <span className="mb-2 block text-xs font-medium tx-strong">Asset Name <span className="text-[var(--primary)]">*</span></span>
                <input name="name" required value={formData.name} onChange={handleFormChange} className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]" />
              </label>
              
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-xs font-medium tx-strong">Category <span className="text-[var(--primary)]">*</span></span>
                  <select name="category" value={formData.category} onChange={handleFormChange} className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]">
                    <option>Food</option>
                    <option>Water</option>
                    <option>Medical</option>
                    <option>Vehicles</option>
                    <option>Shelter Supplies</option>
                    <option>Specialist Equipment</option>
                  </select>
                </label>
                
                <label className="block">
                  <span className="mb-2 block text-xs font-medium tx-strong">Location <span className="text-[var(--primary)]">*</span></span>
                  <input name="location" required value={formData.location} onChange={handleFormChange} className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]" />
                </label>
                
                <label className="block">
                  <span className="mb-2 block text-xs font-medium tx-strong">Quantity <span className="text-[var(--primary)]">*</span></span>
                  <input name="quantity" required min="0" type="number" value={formData.quantity} onChange={handleFormChange} className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]" />
                </label>
                
                <label className="block">
                  <span className="mb-2 block text-xs font-medium tx-strong">Minimum Threshold <span className="text-[var(--primary)]">*</span></span>
                  <input name="minimumThreshold" required min="0" type="number" value={formData.minimumThreshold} onChange={handleFormChange} className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]" />
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs font-medium tx-strong">Unit</span>
                  <select name="unit" value={formData.unit} onChange={handleFormChange} className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]">
                    <option value="units">units</option>
                    <option value="packs">packs</option>
                    <option value="litres">litres</option>
                    <option value="vehicles">vehicles</option>
                  </select>
                </label>
              </div>
              
              <div className="flex justify-end gap-3 ha-bt pt-5 mt-2">
                <button type="button" onClick={closeAssetModal} className="btn-ghost rounded-lg px-5 py-2.5 text-sm font-medium">Cancel</button>
                <button type="submit" className="rounded-lg bg-[var(--primary)] px-5 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[var(--primary-hover)]">Commit to Database</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {allocateItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-md rounded-2xl shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="allocate-heading">
            <div className="flex items-center justify-between ha-bb px-6 py-5">
              <div>
                <h2 id="allocate-heading" className="text-[15px] font-semibold tx-head">Allocate Resource</h2>
                <p className="mt-1 text-xs tx-muted">{allocateItem.name} · {allocateItem.id}</p>
              </div>
              <button
                type="button"
                onClick={closeAllocateModal}
                disabled={isAllocating}
                className="rounded-lg p-1.5 tx-muted hover:bg-[var(--surface-2)] disabled:cursor-not-allowed"
                aria-label="Close allocation modal"
              >
                ×
              </button>
            </div>
            <form onSubmit={submitAllocation} className="space-y-5 p-6">
              <div className="grid grid-cols-3 gap-3">
                <div className="ha-card rounded-xl border border-[var(--line-btn)] p-3 text-center">
                  <p className="text-[10px] font-medium uppercase tracking-wide tx-muted">Total</p>
                  <p className="mt-1 text-lg font-semibold tx-head">{allocateItem.quantity} {allocateItem.unit}</p>
                </div>
                <div className="ha-card rounded-xl border border-[var(--line-btn)] p-3 text-center">
                  <p className="text-[10px] font-medium uppercase tracking-wide tx-muted">Allocated</p>
                  <p className="mt-1 text-lg font-semibold tx-head">{allocateItem.allocatedQuantity ?? 0} {allocateItem.unit}</p>
                </div>
                <div className="ha-card rounded-xl border border-[var(--line-btn)] p-3 text-center">
                  <p className="text-[10px] font-medium uppercase tracking-wide tx-muted">Available</p>
                  <p className="mt-1 text-lg font-semibold text-emerald-500">
                    {allocateItem.available ?? Math.max(0, allocateItem.quantity - (allocateItem.allocatedQuantity ?? 0))} {allocateItem.unit}
                  </p>
                </div>
              </div>

              <label className="block">
                <span className="mb-2 block text-xs font-medium tx-strong">Quantity *</span>
                <input
                  required
                  min="1"
                  type="number"
                  value={allocateQuantity}
                  onChange={(event) => setAllocateQuantity(event.target.value)}
                  className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                />
              </label>

              <label className="block">
                <span className="mb-2 block text-xs font-medium tx-strong">Notes</span>
                <textarea
                  value={allocateNotes}
                  onChange={(event) => setAllocateNotes(event.target.value)}
                  rows={3}
                  className="w-full resize-none rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
                />
              </label>

              {allocateError && (
                <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500">
                  {allocateError}
                </div>
              )}

              <div className="flex justify-end gap-3 ha-bt pt-4">
                <button type="button" onClick={closeAllocateModal} disabled={isAllocating} className="btn-ghost rounded-lg px-4 py-2 text-sm disabled:cursor-not-allowed">Cancel</button>
                <button type="submit" disabled={isAllocating} className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60">
                  {isAllocating ? 'Allocating...' : 'Allocate'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {ledgerItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-2xl rounded-2xl shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="ledger-heading">
            <div className="flex items-center justify-between ha-bb px-6 py-5">
              <div>
                <h2 id="ledger-heading" className="text-[15px] font-semibold tx-head">Resource Ledger</h2>
                <p className="mt-1 text-xs tx-muted">{ledgerItem.name} · {ledgerItem.id}</p>
              </div>
              <button type="button" onClick={() => setLedgerItem(null)} className="rounded-lg p-1.5 tx-muted hover:bg-[var(--surface-2)]" aria-label="Close ledger">
                ×
              </button>
            </div>
            <div className="max-h-[420px] overflow-auto p-6">
              {isLedgerLoading ? (
                <p className="text-sm tx-muted">Loading ledger...</p>
              ) : ledgerEntries.length === 0 ? (
                <p className="text-sm tx-muted">No resource transactions recorded.</p>
              ) : (
                <div className="space-y-3">
                  {ledgerEntries.map((entry) => (
                    <div key={entry.id} className="ha-card rounded-xl border border-[var(--line-btn)] p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold tx-head">{entry.transactionType}</p>
                          {entry.notes && <p className="mt-1 text-xs tx-muted">{entry.notes}</p>}
                          {entry.performedBy && <p className="mt-1 text-[11px] tx-faint">By {entry.performedBy}</p>}
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-semibold tx-head">{entry.quantityChanged} {ledgerItem.unit}</p>
                          <p className="mt-1 text-[11px] tx-muted">{new Date(entry.createdAt).toLocaleString()}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {partnerItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-md rounded-2xl shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="partner-heading">
            <div className="flex items-center justify-between ha-bb px-6 py-5">
              <h2 id="partner-heading" className="text-[15px] font-semibold tx-head">Request Partner Assistance</h2>
              <button type="button" onClick={() => setPartnerItem(null)} className="rounded-lg p-1.5 tx-muted hover:bg-[var(--surface-2)]" aria-label="Close partner assistance modal">×</button>
            </div>
            <form onSubmit={requestPartnerAssistance} className="space-y-4 p-6">
              <p className="text-xs tx-muted">Resource: <span className="font-semibold tx-head">{partnerItem.name}</span></p>
              <label className="block">
                <span className="mb-2 block text-xs font-medium tx-strong">Partner Organization *</span>
                <input required value={partnerName} onChange={(event) => setPartnerName(event.target.value)} className="w-full rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)]" />
              </label>
              <label className="block">
                <span className="mb-2 block text-xs font-medium tx-strong">Notes</span>
                <textarea value={partnerNotes} onChange={(event) => setPartnerNotes(event.target.value)} rows={3} className="w-full resize-none rounded-lg border border-[var(--line-btn)] bg-[var(--surface)] px-4 py-2.5 text-sm tx-head outline-none focus:border-[var(--primary)]" />
              </label>
              <div className="flex justify-end gap-3 ha-bt pt-4">
                <button type="button" onClick={() => setPartnerItem(null)} className="btn-ghost rounded-lg px-4 py-2 text-sm">Cancel</button>
                <button type="submit" className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white">Submit Request</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}