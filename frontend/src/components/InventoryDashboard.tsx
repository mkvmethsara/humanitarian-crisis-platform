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

type StockStatusFilter = 'ALL' | InventoryItem['status'];

const inputClass =
  'w-full rounded-full border border-[var(--line-btn)] bg-[var(--surface-2)] px-4 py-2.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]';
const textareaClass =
  'w-full resize-none rounded-2xl border border-[var(--line-btn)] bg-[var(--surface-2)] p-3.5 text-sm tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]';

export default function InventoryDashboard() {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingResupplyIds, setPendingResupplyIds] = useState<string[]>([]);
  const [toast, setToast] = useState<ToastNotification | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter>('ALL');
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
  const [assetValidationError, setAssetValidationError] = useState<string | null>(null);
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

  const inStockCount = inventory.filter((item) => item.status === 'In Stock').length;
  const lowStockCount = inventory.filter((item) => item.status === 'Low Stock').length;
  const depletedCount = inventory.filter((item) => item.status === 'Depleted').length;
  const criticalItems = [...inventory]
    .filter((item) => item.status === 'Low Stock' || item.status === 'Depleted')
    .sort((a, b) => a.available - b.available)
    .slice(0, 3);
  const hasShortages = criticalItems.length > 0;

  const filteredInventory = inventory.filter((item) => {
    const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter;
    const query = searchQuery.toLowerCase();
    const matchesSearch =
      !query ||
      item.name.toLowerCase().includes(query) ||
      item.location.toLowerCase().includes(query) ||
      item.category.toLowerCase().includes(query);
    return matchesStatus && matchesSearch;
  });

  const statusTabs: Array<{ key: StockStatusFilter; label: string; count: number }> = [
    { key: 'ALL', label: 'All', count: inventory.length },
    { key: 'In Stock', label: 'In Stock', count: inStockCount },
    { key: 'Low Stock', label: 'Low Stock', count: lowStockCount },
    { key: 'Depleted', label: 'Depleted', count: depletedCount },
  ];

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

    if (!formData.name.trim() || !formData.location.trim()) {
      setAssetValidationError('Asset name and location are required.');
      return;
    }
    if (!Number.isFinite(quantity) || !Number.isInteger(quantity) || quantity < 0) {
      setAssetValidationError('Quantity must be a whole number greater than or equal to zero.');
      return;
    }
    if (!Number.isFinite(minimumThreshold) || !Number.isInteger(minimumThreshold) || minimumThreshold < 0) {
      setAssetValidationError('Minimum threshold must be a whole number greater than or equal to zero.');
      return;
    }

    setAssetValidationError(null);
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
      setToast({ type: 'success', message: `${response.data.name} registered in inventory.` });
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
    setAssetValidationError(null);
    setFormData({ name: '', category: 'Medical', quantity: '', minimumThreshold: '', location: '', unit: 'units' });
  };

  const kpiCards = [
    {
      label: 'Total unique assets',
      value: inventory.length.toLocaleString(),
      sub: `${inStockCount} healthy in stock`,
      subClass: 'tx-muted',
      valueClass: 'tx-head',
      glow: 'bg-teal-400/15',
    },
    {
      label: 'Critical low stock',
      value: lowStockCount.toLocaleString(),
      sub: lowStockCount > 0 ? 'Below minimum threshold' : 'All thresholds met',
      subClass: lowStockCount > 0 ? 'fg-amber' : 'tx-muted',
      valueClass: lowStockCount > 0 ? 'fg-amber' : 'tx-head',
      glow: 'bg-amber-400/15',
    },
    {
      label: 'Depleted resources',
      value: depletedCount.toLocaleString(),
      sub: depletedCount > 0 ? 'Urgent resupply needed' : 'No depleted items',
      subClass: depletedCount > 0 ? 'fg-red' : 'tx-muted',
      valueClass: depletedCount > 0 ? 'fg-red' : 'tx-head',
      glow: 'bg-red-400/15',
    },
  ];

  return (
    <div className="ha-page flex h-screen overflow-hidden font-sans antialiased">
      <Sidebar activeTab="inventory" />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Unified Top Header */}
        <header className="ha-header sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between px-8">
          <div className="tx-muted text-[13px]">
            Human Aid <span className="tx-faint mx-1.5">/</span>
            <span className="tx-head font-medium">Inventory &amp; resources</span>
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
                <h1 className="tx-head text-[26px] font-semibold tracking-tight">Inventory &amp; resources</h1>
                <p className="tx-muted mt-1 text-sm">
                  Monitor supply stock levels, allocate relief items, and track resupply history.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAssetValidationError(null);
                  setIsAddModalOpen(true);
                }}
                className="btn-teal inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-medium transition-all duration-200"
              >
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M12 4v16m8-8H4" />
                </svg>
                Register Asset
              </button>
            </div>

            {/* KPI Cards */}
            <section className="grid gap-4 sm:grid-cols-3" aria-label="Inventory telemetry">
              {kpiCards.map((card) => (
                <div
                  key={card.label}
                  className="ha-card ha-card-lift relative flex flex-col justify-between overflow-hidden rounded-3xl p-5"
                >
                  <div aria-hidden="true" className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl ${card.glow}`} />
                  <p className="relative z-10 text-xs font-medium uppercase tracking-wider tx-muted">{card.label}</p>
                  <p className={`relative z-10 mt-3 text-3xl font-semibold leading-none tracking-tight tabular-nums ${card.valueClass}`}>
                    {card.value}
                  </p>
                  <p className={`relative z-10 mt-3 text-xs font-medium ${card.subClass}`}>{card.sub}</p>
                </div>
              ))}
            </section>

            {/* Stock Status / Critical Shortage Banner */}
            <section
              className={`${hasShortages ? 'ha-attn' : 'ha-attn-calm'} flex flex-col gap-4 rounded-3xl p-5 sm:flex-row sm:items-center sm:justify-between`}
              aria-label="Critical inventory alert"
            >
              <div className="flex items-start gap-3.5">
                <span className={`${hasShortages ? 'tile-red' : 'tile-teal'} flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl`}>
                  {hasShortages ? (
                    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.5m0 3.5h.01M10.3 4.2 2.7 17.5A2 2 0 0 0 4.4 20.5h15.2a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" />
                    </svg>
                  ) : (
                    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                      <circle cx="12" cy="12" r="9" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="m8.5 12.5 2.5 2.5 4.5-5" />
                    </svg>
                  )}
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="tx-head text-sm font-semibold">
                      {hasShortages ? 'Critical shortages detected' : 'No critical shortages detected'}
                    </h2>
                    <span className={`ha-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${hasShortages ? 'pill-red' : 'pill-teal'}`}>
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      {hasShortages ? `${criticalItems.length} item${criticalItems.length === 1 ? '' : 's'} flagged` : 'All clear'}
                    </span>
                  </div>
                  {hasShortages ? (
                    <>
                      <p className="tx-body mt-1 text-xs">
                        {criticalItems.map((item) => `${item.name} — ${item.location}`).join(' · ')}
                      </p>
                      <p className="tx-muted mt-0.5 text-[11px]">
                        Available: {criticalItems.map((item) => `${item.available} ${item.unit}`).join(' · ')}
                      </p>
                    </>
                  ) : (
                    <p className="tx-muted mt-1 text-xs">
                      All tracked resources currently meet their minimum stock thresholds.
                    </p>
                  )}
                </div>
              </div>

              {criticalItems[0] && (
                <button
                  type="button"
                  onClick={() => setPartnerItem(criticalItems[0])}
                  className="btn-red shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-xs font-medium transition-all duration-200"
                >
                  Request Partner Assistance
                </button>
              )}
            </section>

            {/* Logistics Data Table */}
            <section className="ha-card overflow-hidden rounded-3xl" aria-labelledby="inventory-table-heading">
              <div className="ha-bb space-y-3.5 px-6 py-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 id="inventory-table-heading" className="tx-head text-[15px] font-semibold">Logistics register</h2>
                    <p className="tx-muted mt-0.5 text-xs">Live resource stock, allocations, and warehouse locations</p>
                  </div>

                  <label className="relative block w-full sm:w-72">
                    <span className="sr-only">Filter inventory</span>
                    <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 tx-faint" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <circle cx="11" cy="11" r="7" />
                      <path d="m20 20-4-4" />
                    </svg>
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="Filter resources or location..."
                      className="w-full rounded-full border border-[var(--line-btn)] bg-[var(--surface-2)] py-2 pl-10 pr-4 text-xs tx-head placeholder-[var(--tx-faint)] outline-none transition-colors focus:border-[var(--primary)]"
                    />
                  </label>
                </div>

                <div className="ha-tabs inline-flex flex-wrap gap-1 rounded-full p-1" role="group" aria-label="Filter by stock status">
                  {statusTabs.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setStatusFilter(tab.key)}
                      className={`ha-tab ${statusFilter === tab.key ? 'ha-tab-active' : ''} flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium transition-all duration-200`}
                    >
                      {tab.label}
                      <span className="ha-tab-count rounded-full px-1.5 text-[10px]">{tab.count}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="ops-scroll overflow-x-auto">
                <table className="w-full min-w-[980px] text-left text-sm">
                  <thead className="ha-thead">
                    <tr>
                      <th className="tx-muted px-6 py-3 text-[11px] font-medium uppercase tracking-wider">Resource</th>
                      <th className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Category</th>
                      <th className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Total</th>
                      <th className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Allocated</th>
                      <th className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Available</th>
                      <th className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Min Threshold</th>
                      <th className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Status</th>
                      <th className="tx-muted px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Location</th>
                      <th className="tx-muted px-6 py-3 text-right text-[11px] font-medium uppercase tracking-wider">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="ha-divide">
                    {isLoading ? (
                      <tr>
                        <td colSpan={9} className="tx-muted px-6 py-12 text-center text-sm">
                          Loading inventory...
                        </td>
                      </tr>
                    ) : errorMessage ? (
                      <tr>
                        <td colSpan={9} className="fg-red px-6 py-12 text-center text-sm">
                          {errorMessage}
                        </td>
                      </tr>
                    ) : filteredInventory.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-6 py-14 text-center">
                          <div className="mx-auto flex max-w-xs flex-col items-center">
                            <div className="tile-teal mb-3 flex h-12 w-12 items-center justify-center rounded-full">
                              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M4 7.5L12 3l8 4.5M4 7.5v9L12 21l8-4.5v-9M4 7.5l8 4.5m0 0l8-4.5M12 12v9" />
                              </svg>
                            </div>
                            <p className="tx-head text-sm font-semibold">No inventory assets found</p>
                            <p className="tx-muted mt-1 text-xs">
                              {inventory.length === 0
                                ? 'Register your first relief supply asset to start tracking stock.'
                                : 'Try clearing your search query or changing the stock filter.'}
                            </p>
                            {inventory.length === 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAssetValidationError(null);
                                  setIsAddModalOpen(true);
                                }}
                                className="btn-teal mt-4 rounded-full px-4 py-2 text-xs font-medium"
                              >
                                + Register First Asset
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredInventory.map((item) => {
                        const isPending = pendingResupplyIds.includes(item.id);
                        const isStocked = item.status === 'In Stock';

                        let pillClass = 'pill-green';
                        let dotClass = 'bg-teal-400';
                        if (item.status === 'Depleted') {
                          pillClass = 'pill-red';
                          dotClass = 'bg-red-400';
                        } else if (item.status === 'Low Stock') {
                          pillClass = 'pill-amber';
                          dotClass = 'bg-amber-400';
                        }

                        return (
                          <tr key={item.id} className="ha-row group transition-colors duration-150">
                            <td className="whitespace-nowrap px-6 py-4">
                              <div className="tx-head text-sm font-medium transition-colors group-hover:text-[var(--primary)]">
                                {item.name}
                              </div>
                              <div className="mt-0.5 font-mono text-[10px] tx-muted" title={item.id}>
                                {item.id.length > 12 ? item.id.slice(0, 8).toUpperCase() : item.id}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4">
                              <span className="ha-pill pill-slate rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                                {item.category}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-sm font-medium tabular-nums tx-head">
                              {item.quantity} <span className="tx-muted text-xs font-normal">{item.unit}</span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-sm tabular-nums tx-body">
                              {item.allocatedQuantity ?? 0} <span className="tx-muted text-xs">{item.unit}</span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-sm font-medium tabular-nums tx-head">
                              {item.available ?? Math.max(0, item.quantity - (item.allocatedQuantity ?? 0))}{' '}
                              <span className="tx-muted text-xs font-normal">{item.unit}</span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-xs tabular-nums tx-muted">
                              {item.minimumThreshold}
                            </td>
                            <td className="whitespace-nowrap px-4 py-4">
                              <span className={`ha-pill ${pillClass} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium`}>
                                <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
                                {item.status}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-xs tx-body">{item.location}</td>
                            <td className="whitespace-nowrap px-6 py-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openAllocateModal(item)}
                                  className="ha-pill pill-teal rounded-full px-3 py-1 text-[11px] font-medium transition hover:brightness-110"
                                >
                                  Allocate
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void openLedger(item)}
                                  className="btn-ghost rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200"
                                >
                                  Ledger
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void requestResupply(item.id)}
                                  disabled={isPending || isStocked}
                                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-45 ${
                                    isStocked ? 'btn-ghost' : 'btn-amber'
                                  }`}
                                >
                                  {isPending && (
                                    <span
                                      className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                                      aria-hidden="true"
                                    />
                                  )}
                                  {isPending ? 'Requesting...' : isStocked ? 'In Stock' : 'Resupply'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`ha-card fixed bottom-6 right-6 z-50 flex items-center gap-3 rounded-2xl px-4 py-3 text-xs font-medium shadow-xl ${
            toast.type === 'success' ? 'border-teal-500/35 tx-head' : 'border-red-500/35 tx-head'
          }`}
        >
          <span
            className={`h-2 w-2 flex-shrink-0 rounded-full ${toast.type === 'success' ? 'bg-teal-400' : 'bg-red-400'}`}
            aria-hidden="true"
          />
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 rounded-full p-1 tx-muted transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--tx-head)]"
            aria-label="Dismiss notification"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {/* Register Incoming Asset Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-xl rounded-3xl shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="register-asset-heading">
            <div className="ha-bb flex items-center justify-between px-6 py-5">
              <div>
                <h2 id="register-asset-heading" className="tx-head text-lg font-semibold">Register incoming asset</h2>
                <p className="tx-muted mt-0.5 text-xs">Add a new relief supply or equipment entry to the register</p>
              </div>
              <button
                type="button"
                onClick={closeAssetModal}
                className="rounded-full p-1.5 tx-muted transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--tx-head)]"
                aria-label="Close modal"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-6">
              {assetValidationError && (
                <div role="alert" className="ha-pill pill-red rounded-2xl px-4 py-3 text-xs font-medium">
                  {assetValidationError}
                </div>
              )}
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium tx-muted">Asset Name <span className="fg-teal">*</span></span>
                <input name="name" required placeholder="e.g. Emergency Medical Kits" value={formData.name} onChange={handleFormChange} className={inputClass} />
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium tx-muted">Category <span className="fg-teal">*</span></span>
                  <select name="category" value={formData.category} onChange={handleFormChange} className={inputClass}>
                    <option>Food</option>
                    <option>Water</option>
                    <option>Medical</option>
                    <option>Vehicles</option>
                    <option>Shelter Supplies</option>
                    <option>Specialist Equipment</option>
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium tx-muted">Location <span className="fg-teal">*</span></span>
                  <input name="location" required placeholder="e.g. Colombo Central Depot" value={formData.location} onChange={handleFormChange} className={inputClass} />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium tx-muted">Quantity <span className="fg-teal">*</span></span>
                  <input name="quantity" required min="0" type="number" placeholder="100" value={formData.quantity} onChange={handleFormChange} className={inputClass} />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium tx-muted">Minimum Threshold <span className="fg-teal">*</span></span>
                  <input name="minimumThreshold" required min="0" type="number" placeholder="25" value={formData.minimumThreshold} onChange={handleFormChange} className={inputClass} />
                </label>

                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-xs font-medium tx-muted">Unit</span>
                  <select name="unit" value={formData.unit} onChange={handleFormChange} className={inputClass}>
                    <option value="units">units</option>
                    <option value="packs">packs</option>
                    <option value="litres">litres</option>
                    <option value="vehicles">vehicles</option>
                  </select>
                </label>
              </div>

              <div className="ha-bt mt-2 flex justify-end gap-2 pt-5">
                <button type="button" onClick={closeAssetModal} className="btn-ghost rounded-full px-5 py-2 text-xs font-medium">Cancel</button>
                <button type="submit" className="btn-teal rounded-full px-5 py-2 text-xs font-medium">Register Asset</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Allocate Resource Modal */}
      {allocateItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-md rounded-3xl shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="allocate-heading">
            <div className="ha-bb flex items-center justify-between px-6 py-5">
              <div>
                <h2 id="allocate-heading" className="tx-head text-lg font-semibold">Allocate resource</h2>
                <p className="mt-0.5 text-xs tx-muted">{allocateItem.name}</p>
              </div>
              <button
                type="button"
                onClick={closeAllocateModal}
                disabled={isAllocating}
                className="btn-ghost rounded-full px-3 py-1 text-xs disabled:cursor-not-allowed"
                aria-label="Close allocation modal"
              >
                Close
              </button>
            </div>
            <form onSubmit={submitAllocation} className="space-y-4 p-6">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="ha-subcard rounded-2xl p-3 text-center">
                  <p className="text-[10px] font-medium uppercase tracking-wider tx-muted">Total</p>
                  <p className="mt-1 text-base font-semibold tabular-nums tx-head">{allocateItem.quantity} {allocateItem.unit}</p>
                </div>
                <div className="ha-subcard rounded-2xl p-3 text-center">
                  <p className="text-[10px] font-medium uppercase tracking-wider tx-muted">Allocated</p>
                  <p className="mt-1 text-base font-semibold tabular-nums tx-head">{allocateItem.allocatedQuantity ?? 0} {allocateItem.unit}</p>
                </div>
                <div className="ha-subcard rounded-2xl p-3 text-center">
                  <p className="text-[10px] font-medium uppercase tracking-wider tx-muted">Available</p>
                  <p className="fg-teal mt-1 text-base font-semibold tabular-nums">
                    {allocateItem.available ?? Math.max(0, allocateItem.quantity - (allocateItem.allocatedQuantity ?? 0))} {allocateItem.unit}
                  </p>
                </div>
              </div>

              <label className="block">
                <span className="mb-1.5 block text-xs font-medium tx-muted">Quantity <span className="fg-teal">*</span></span>
                <input
                  required
                  min="1"
                  type="number"
                  value={allocateQuantity}
                  onChange={(event) => setAllocateQuantity(event.target.value)}
                  className={inputClass}
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-medium tx-muted">Notes</span>
                <textarea
                  value={allocateNotes}
                  onChange={(event) => setAllocateNotes(event.target.value)}
                  rows={3}
                  className={textareaClass}
                />
              </label>

              {allocateError && (
                <div role="alert" className="ha-pill pill-red rounded-2xl px-4 py-3 text-xs font-medium">
                  {allocateError}
                </div>
              )}

              <div className="ha-bt flex justify-end gap-2 pt-4">
                <button type="button" onClick={closeAllocateModal} disabled={isAllocating} className="btn-ghost rounded-full px-4 py-2 text-xs font-medium disabled:cursor-not-allowed">
                  Cancel
                </button>
                <button type="submit" disabled={isAllocating} className="btn-teal rounded-full px-5 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-60">
                  {isAllocating ? 'Allocating...' : 'Allocate'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Resource Ledger Modal */}
      {ledgerItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-2xl rounded-3xl shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="ledger-heading">
            <div className="ha-bb flex items-center justify-between px-6 py-5">
              <div>
                <h2 id="ledger-heading" className="tx-head text-lg font-semibold">Resource ledger</h2>
                <p className="mt-0.5 text-xs tx-muted">{ledgerItem.name} · {ledgerItem.location}</p>
              </div>
              <button
                type="button"
                onClick={() => setLedgerItem(null)}
                className="btn-ghost rounded-full px-3 py-1 text-xs"
                aria-label="Close ledger"
              >
                Close
              </button>
            </div>
            <div className="ops-scroll max-h-[420px] overflow-auto p-6">
              {isLedgerLoading ? (
                <p className="tx-muted py-6 text-center text-sm">Loading ledger...</p>
              ) : ledgerEntries.length === 0 ? (
                <p className="ha-subcard tx-muted rounded-2xl p-6 text-center text-sm">No resource transactions recorded.</p>
              ) : (
                <div className="space-y-2.5">
                  {ledgerEntries.map((entry) => (
                    <div key={entry.id} className="ha-subcard rounded-2xl p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="tx-head text-sm font-semibold">{entry.transactionType}</p>
                          {entry.notes && <p className="mt-1 text-xs tx-muted">{entry.notes}</p>}
                          {entry.performedBy && <p className="mt-1 text-[11px] tx-faint">By {entry.performedBy}</p>}
                        </div>
                        <div className="text-right">
                          <p className="tx-head text-sm font-semibold tabular-nums">{entry.quantityChanged} {ledgerItem.unit}</p>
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

      {/* Request Partner Assistance Modal */}
      {partnerItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <section className="ha-card w-full max-w-md rounded-3xl shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="partner-heading">
            <div className="ha-bb flex items-center justify-between px-6 py-5">
              <h2 id="partner-heading" className="tx-head text-lg font-semibold">Request partner assistance</h2>
              <button
                type="button"
                onClick={() => setPartnerItem(null)}
                className="btn-ghost rounded-full px-3 py-1 text-xs"
                aria-label="Close partner assistance modal"
              >
                Close
              </button>
            </div>
            <form onSubmit={requestPartnerAssistance} className="space-y-4 p-6">
              <p className="ha-subcard rounded-2xl px-4 py-3 text-xs tx-muted">
                Resource: <span className="font-semibold tx-head">{partnerItem.name}</span>
              </p>
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium tx-muted">Partner Organization <span className="fg-teal">*</span></span>
                <input required value={partnerName} onChange={(event) => setPartnerName(event.target.value)} className={inputClass} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium tx-muted">Notes</span>
                <textarea value={partnerNotes} onChange={(event) => setPartnerNotes(event.target.value)} rows={3} className={textareaClass} />
              </label>
              <div className="ha-bt flex justify-end gap-2 pt-4">
                <button type="button" onClick={() => setPartnerItem(null)} className="btn-ghost rounded-full px-4 py-2 text-xs font-medium">
                  Cancel
                </button>
                <button type="submit" className="btn-teal rounded-full px-5 py-2 text-xs font-medium">
                  Submit Request
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}