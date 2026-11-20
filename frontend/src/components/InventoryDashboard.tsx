import { useEffect, useState } from 'react';
import Sidebar from './Sidebar';
import HeaderActions from './HeaderActions';
import axiosClient from '../api/axiosClient';
import '../context/useTheme';

interface InventoryItem {
  id: string;
  name: string;
  category: 'Medical' | 'Rations' | 'Vehicles';
  quantity: number;
  minimumThreshold: number;
  status: 'In Stock' | 'Low Stock' | 'Depleted';
  location: string;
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
  const [formData, setFormData] = useState({
    name: '',
    category: 'Medical' as InventoryItem['category'],
    quantity: '',
    minimumThreshold: '',
    location: '',
  });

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
      setFormData({ name: '', category: 'Medical', quantity: '', minimumThreshold: '', location: '' });
      setIsAddModalOpen(false);
      setErrorMessage(null);
    } catch (error: unknown) {
      console.error('Unable to register inventory asset:', error);
      setErrorMessage('Unable to register asset. Please try again.');
    }
  };

  const closeAssetModal = () => {
    setIsAddModalOpen(false);
    setFormData({ name: '', category: 'Medical', quantity: '', minimumThreshold: '', location: '' });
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
                  <h2 className="mt-1 text-sm font-semibold tx-head">Medical Supplies — Galle Medical Hub</h2>
                  <p className="mt-1 text-[11px] font-medium tx-muted">Current stock: 18 units / Demand: 60 units</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSearchQuery('Medical')}
                className="whitespace-nowrap rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-2 text-xs font-medium uppercase tracking-wide text-red-500 transition-colors hover:bg-red-500/20"
              >
                Review affected requests
              </button>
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
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Quantity</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Min Threshold</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Status</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted">Location</th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wide tx-muted text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="ha-divide">
                    {isLoading ? (
                      <tr>
                        <td colSpan={7} className="px-6 py-10 text-center text-sm tx-faint">
                          Loading inventory...
                        </td>
                      </tr>
                    ) : errorMessage ? (
                      <tr>
                        <td colSpan={7} className="px-6 py-10 text-center text-sm text-red-500">
                          {errorMessage}
                        </td>
                      </tr>
                    ) : filteredInventory.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-6 py-10 text-center text-sm tx-faint">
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
                          <td className="whitespace-nowrap px-6 py-4 text-sm font-semibold tx-head">{item.quantity}</td>
                          <td className="whitespace-nowrap px-6 py-4 text-xs tx-muted">{item.minimumThreshold}</td>
                          <td className="whitespace-nowrap px-6 py-4">
                            <span className={`ha-pill ${pillClass} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true"></span>
                              {item.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm tx-body">{item.location}</td>
                          <td className="whitespace-nowrap px-6 py-4 text-right">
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
                    <option>Medical</option>
                    <option>Rations</option>
                    <option>Vehicles</option>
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
              </div>
              
              <div className="flex justify-end gap-3 ha-bt pt-5 mt-2">
                <button type="button" onClick={closeAssetModal} className="btn-ghost rounded-lg px-5 py-2.5 text-sm font-medium">Cancel</button>
                <button type="submit" className="rounded-lg bg-[var(--primary)] px-5 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[var(--primary-hover)]">Commit to Database</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}