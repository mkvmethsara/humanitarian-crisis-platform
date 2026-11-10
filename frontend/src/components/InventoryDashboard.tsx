import { useEffect, useState } from 'react';
import Sidebar from './Sidebar';
import axiosClient from '../api/axiosClient';

interface InventoryItem {
  id: string;
  name: string;
  category: 'Medical' | 'Rations' | 'Vehicles';
  quantity: number;
  minimumThreshold: number;
  status: 'In Stock' | 'Low Stock' | 'Depleted';
  location: string;
}

const panelClass = 'rounded-xl border border-[#13283d] bg-[#0a1628]/70';

const statusStyles: Record<InventoryItem['status'], string> = {
  'In Stock': 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  'Low Stock': 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  Depleted: 'border-red-500/30 bg-red-500/10 text-red-300',
};

const statusDotStyles: Record<InventoryItem['status'], string> = {
  'In Stock': 'bg-cyan-400',
  'Low Stock': 'bg-amber-400',
  Depleted: 'bg-red-500',
};

export default function InventoryDashboard() {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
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
  const lowStockCount = inventory.filter((item) => item.status === 'Low Stock').length;
  const depletedCount = inventory.filter((item) => item.status === 'Depleted').length;
  const firstDepletedItem = inventory.find((item) => item.status === 'Depleted');
  const filteredInventory = inventory.filter((item) =>
    item.name.toLowerCase().includes(searchQuery.toLowerCase())
    || item.location.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const handleResupply = async (id: string) => {
    const input = window.prompt('Enter incoming resupply quantity:');
    const quantity = input === null ? Number.NaN : Number.parseInt(input, 10);

    if (!Number.isInteger(quantity) || quantity <= 0) {
      return;
    }

    try {
      const response = await axiosClient.put<InventoryItem>(
        `/Inventory/${id}`,
        quantity,
        { headers: { 'Content-Type': 'application/json' } },
      );
      setInventory((currentInventory) =>
        currentInventory.map((item) => (item.id === id ? response.data : item)),
      );
      setErrorMessage(null);
    } catch (error: unknown) {
      console.error('Unable to resupply inventory item:', error);
      setErrorMessage('Unable to resupply asset. Please try again.');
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
    <div className="flex h-screen overflow-hidden bg-[#050b17] font-sans text-slate-200">
      <Sidebar activeTab="inventory" />
      <main className="relative flex flex-1 flex-col overflow-hidden bg-[#050b17]">
        <div
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f1a_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f1a_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_70%,transparent_100%)]"
          aria-hidden="true"
        ></div>

        <header className="relative flex h-16 flex-shrink-0 items-center justify-between border-b border-[#111f33] px-6">
          <div className="flex items-center space-x-3 font-mono text-[11px] uppercase tracking-[0.25em]">
            <span className="text-slate-500">Human Aid</span>
            <span className="text-slate-600">/</span>
            <span className="font-semibold text-cyan-400">Logistics &amp; Resources</span>
          </div>
          <div className="flex items-center rounded-md border border-[#163046] bg-[#0a1628]/70 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.15em]">
            <span className="relative mr-2.5 flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-75"></span>
              <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-400"></span>
            </span>
            <span className="font-semibold text-cyan-300">System connected</span>
            <span className="ml-3 border-l border-[#1a3049] pl-3 text-slate-500">Prototype</span>
          </div>
        </header>

        <div className="relative flex-1 overflow-auto scroll-smooth p-6 lg:p-8">
          <div className="mx-auto max-w-7xl space-y-6">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-500/80">{'// Theater: Western Province'}</div>
              <h1 className="mt-2 text-2xl font-medium text-slate-50">Inventory &amp; Resources</h1>
              <p className="mt-1 text-sm text-slate-400">Tactical supply visibility across the active humanitarian response grid.</p>
            </div>

            <section className="grid gap-4 md:grid-cols-3" aria-label="Inventory telemetry">
              <div className={`${panelClass} p-5`}>
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">Total Unique Assets</p>
                <p className="mt-3 font-mono text-4xl font-bold text-slate-100">{inventory.length}</p>
              </div>
              <div className={`${panelClass} p-5`}>
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">Critical Low Stock</p>
                <p className="mt-3 font-mono text-4xl font-bold text-amber-400">{lowStockCount}</p>
              </div>
              <div className={`${panelClass} p-5`}>
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">Depleted Resources</p>
                <p className="mt-3 font-mono text-4xl font-bold text-red-400">{depletedCount}</p>
              </div>
            </section>

            {firstDepletedItem && (
              <section className="flex flex-col gap-4 rounded-xl border border-red-500/25 bg-red-500/10 p-5 text-red-200 sm:flex-row sm:items-center sm:justify-between" aria-label="Critical inventory alert">
                <div className="flex items-start gap-3">
                  <span className="mt-1 flex h-2.5 w-2.5 flex-shrink-0 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" aria-hidden="true"></span>
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-red-400">Critical shortage</p>
                    <h2 className="mt-1 text-sm font-semibold text-red-200">{firstDepletedItem.name} — {firstDepletedItem.location}</h2>
                    <p className="mt-1 font-mono text-[11px] text-red-300/80">Current stock: {firstDepletedItem.quantity} units / Demand: {firstDepletedItem.minimumThreshold} units</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSearchQuery(firstDepletedItem.name)}
                  className="whitespace-nowrap rounded-md border border-red-500/30 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.15em] text-red-300 transition-colors hover:border-red-400/50 hover:bg-red-500/10 hover:text-red-200"
                >
                  Review affected requests
                </button>
              </section>
            )}

            <section className={`${panelClass} overflow-hidden`} aria-labelledby="inventory-table-heading">
              <div className="flex flex-col gap-4 border-b border-[#13283d] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 id="inventory-table-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-100">Logistics Data</h2>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">Live resource allocation register</p>
                </div>
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                  <label className="relative block w-full sm:w-72">
                    <span className="sr-only">Filter inventory</span>
                    <svg className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <circle cx="11" cy="11" r="7"></circle>
                      <path d="m20 20-4-4"></path>
                    </svg>
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="Filter resources..."
                      className="w-full rounded-md border border-[#1a3049] bg-[#08111f] py-2 pl-9 pr-3 font-mono text-xs text-slate-200 outline-none transition-colors placeholder:text-slate-600 focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsAddModalOpen(true)}
                    className="rounded-md border border-[#1a3049] bg-[#0a1628] px-4 py-2 font-mono text-xs uppercase text-cyan-400 transition-colors hover:bg-[#0f1f35]"
                  >
                    + Register Asset
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-left">
                  <thead className="bg-[#08111f]/60 font-mono text-[10px] uppercase tracking-widest text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-medium">Resource</th>
                      <th className="px-5 py-3 font-medium">Category</th>
                      <th className="px-5 py-3 font-medium">Quantity</th>
                      <th className="px-5 py-3 font-medium">Minimum Threshold</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 font-medium">Location</th>
                      <th className="px-5 py-3 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#13283d]">
                    {isLoading ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-8 text-center font-mono text-xs uppercase tracking-widest text-slate-500">
                          Loading inventory...
                        </td>
                      </tr>
                    ) : errorMessage ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-8 text-center font-mono text-xs text-red-300">
                          {errorMessage}
                        </td>
                      </tr>
                    ) : filteredInventory.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-8 text-center font-mono text-xs uppercase tracking-widest text-slate-500">
                          No inventory assets found.
                        </td>
                      </tr>
                    ) : (filteredInventory.map((item) => {
                      return (
                        <tr key={item.id} className="transition-colors hover:bg-white/[0.02]">
                          <td className="whitespace-nowrap px-5 py-4">
                            <div className="font-medium text-slate-200">{item.name}</div>
                            <div className="mt-1 font-mono text-[10px] text-slate-600">{item.id}</div>
                          </td>
                          <td className="whitespace-nowrap px-5 py-4 font-mono text-xs text-slate-400">{item.category}</td>
                          <td className="whitespace-nowrap px-5 py-4 font-mono text-sm text-slate-200">{item.quantity}</td>
                          <td className="whitespace-nowrap px-5 py-4 font-mono text-sm text-slate-400">{item.minimumThreshold}</td>
                          <td className="whitespace-nowrap px-5 py-4">
                            <span className={`inline-flex items-center gap-2 rounded-md border px-2 py-1 font-mono text-[11px] ${statusStyles[item.status]}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${statusDotStyles[item.status]}`} aria-hidden="true"></span>
                              {item.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-5 py-4 text-sm text-slate-400">{item.location}</td>
                          <td className="whitespace-nowrap px-5 py-4 text-right">
                            <button
                              type="button"
                              onClick={() => void handleResupply(item.id)}
                              className="font-mono text-xs uppercase text-cyan-400 transition-colors hover:text-cyan-300"
                            >
                              Request Resupply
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
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <section className={`${panelClass} w-full max-w-xl bg-[#0a1628]/95`} role="dialog" aria-modal="true" aria-labelledby="register-asset-heading">
            <div className="flex items-center justify-between border-b border-[#13283d] px-6 py-4">
              <h2 id="register-asset-heading" className="font-mono text-sm font-semibold uppercase tracking-[0.2em] text-cyan-300">Register Incoming Asset</h2>
              <button type="button" onClick={closeAssetModal} className="text-xl text-slate-500 hover:text-slate-200" aria-label="Close modal">×</button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4 p-6">
              <label className="block">
                <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-widest text-slate-400">Asset Name</span>
                <input name="name" required value={formData.name} onChange={handleFormChange} className="w-full rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-2 text-sm text-slate-200 outline-none focus:border-cyan-500/50" />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-widest text-slate-400">Category</span>
                  <select name="category" value={formData.category} onChange={handleFormChange} className="w-full rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-2 text-sm text-slate-200 outline-none focus:border-cyan-500/50">
                    <option>Medical</option>
                    <option>Rations</option>
                    <option>Vehicles</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-widest text-slate-400">Location</span>
                  <input name="location" required value={formData.location} onChange={handleFormChange} className="w-full rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-2 text-sm text-slate-200 outline-none focus:border-cyan-500/50" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-widest text-slate-400">Quantity</span>
                  <input name="quantity" required min="0" type="number" value={formData.quantity} onChange={handleFormChange} className="w-full rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-2 text-sm text-slate-200 outline-none focus:border-cyan-500/50" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-widest text-slate-400">Minimum Threshold</span>
                  <input name="minimumThreshold" required min="0" type="number" value={formData.minimumThreshold} onChange={handleFormChange} className="w-full rounded-md border border-[#1a3049] bg-[#08111f] px-3 py-2 text-sm text-slate-200 outline-none focus:border-cyan-500/50" />
                </label>
              </div>
              <div className="flex justify-end gap-3 border-t border-[#13283d] pt-4">
                <button type="button" onClick={closeAssetModal} className="rounded-md border border-[#1a3049] px-4 py-2 font-mono text-xs uppercase text-slate-400 hover:bg-[#0f1f35] hover:text-slate-200">Cancel</button>
                <button type="submit" className="rounded-md border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 font-mono text-xs uppercase text-cyan-300 hover:bg-cyan-500/20">Commit to Database</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
