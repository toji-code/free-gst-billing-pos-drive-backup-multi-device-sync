import React, { useEffect, useMemo, useState } from 'react';
import { useItemStore } from '../../store/item.store';
import { useTaxStore } from '../../store/tax.store';
import { useInventoryStore } from '../../store/inventory.store';
import { ItemInput, ItemSchema, OpeningBatchSplit } from '../../types/item';
import { Modal } from '../../components/ui/modal';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import {
  AlertTriangle,
  Boxes,
  Check,
  Clock,
  Hash,
  Layers,
  MapPin,
  Package,
  Percent,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Warehouse,
} from 'lucide-react';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';

export const AddEditItemModal: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    isAddEditModalOpen,
    editingItem,
    closeModal,
    saveItem,
    openAdjustStockModal,
    categories,
    units,
    loadCategories,
    loadUnits,
    loadItems,
    loadStats,
    isLoading,
    error,
  } = useItemStore();
  const { taxCodes, loadTaxCodes } = useTaxStore();
  const { stores, batches, loadStores, loadBatches, upsertBatch, deleteBatch } = useInventoryStore();

  const isExistingItem = Boolean(editingItem && (editingItem.item_id || editingItem.id));
  const editingItemId = Number(editingItem?.item_id || editingItem?.id || 0);

  const defaultStoreId = useMemo(() => {
    return stores.find((s) => s.is_default === 1)?.store_id || stores[0]?.store_id || 1;
  }, [stores]);

  const [activeTab, setActiveTab] = useState<'basic' | 'pricing' | 'stock'>('basic');
  const [formData, setFormData] = useState<ItemInput>({
    item_name: '',
    item_type: 1,
    item_code: '',
    item_hsn_sac_code: '',
    category_id: 1,
    base_unit_id: 1,
    secondary_unit_id: null,
    conversion_rate: 1.0,
    item_sale_unit_price: 0,
    item_purchase_unit_price: 0,
    item_tax_id: 1,
    item_tax_type: 1,
    item_mrp: 0,
    item_wholesale_price: 0,
    item_min_wholesale_qty: 0,
    opening_stock_quantity: 0,
    opening_stock_price: 0,
    item_min_stock_quantity: 0,
    item_location: '',
    opening_store_id: 1,
    primary_rack_bin: '',
    opening_batch_number: '',
    opening_mfg_date: '',
    opening_expiry_date: '',
  });

  // Multi-warehouse / batch opening allocations (Create mode)
  const [useMultiWarehouseSplit, setUseMultiWarehouseSplit] = useState(false);
  const [openingSplits, setOpeningSplits] = useState<OpeningBatchSplit[]>([]);

  // Inline Batch Editor (Edit mode)
  const [showAddBatchForm, setShowAddBatchForm] = useState(false);
  const [batchForm, setBatchForm] = useState({
    store_id: 1,
    batch_number: '',
    mfg_date: '',
    expiry_date: '',
    available_qty: 0,
    sync_store_stock: true,
  });
  const [batchSaving, setBatchSaving] = useState(false);

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (isAddEditModalOpen) {
      loadCategories();
      loadUnits();
      loadTaxCodes();
      loadStores();
    }
  }, [isAddEditModalOpen, loadCategories, loadUnits, loadTaxCodes, loadStores]);

  useEffect(() => {
    if (isAddEditModalOpen && isExistingItem && editingItemId > 0) {
      loadBatches({ item_id: editingItemId });
    }
  }, [isAddEditModalOpen, isExistingItem, editingItemId, loadBatches]);

  useEffect(() => {
    if (!isAddEditModalOpen) return;

    if (isExistingItem && editingItem) {
      const matchedPrimaryStore =
        editingItem.warehouse_breakdown?.find((b) => b.quantity > 0)?.store_id ||
        editingItem.warehouse_breakdown?.[0]?.store_id ||
        defaultStoreId;
      const matchedRack =
        editingItem.warehouse_breakdown?.find((b) => b.store_id === matchedPrimaryStore)?.rack_bin_location || '';

      setFormData({
        item_name: editingItem.item_name || '',
        item_type: editingItem.item_type || 1,
        item_code: editingItem.item_code || '',
        item_hsn_sac_code: editingItem.item_hsn_sac_code || '',
        category_id: editingItem.category_id || 1,
        base_unit_id: editingItem.base_unit_id || 1,
        secondary_unit_id: editingItem.secondary_unit_id || null,
        conversion_rate: editingItem.conversion_rate || 1.0,
        item_sale_unit_price: editingItem.item_sale_unit_price || 0,
        item_purchase_unit_price: editingItem.item_purchase_unit_price || 0,
        item_tax_id: editingItem.item_tax_id || 1,
        item_tax_type: editingItem.item_tax_type || 1,
        item_mrp: editingItem.item_mrp || 0,
        item_wholesale_price: editingItem.item_wholesale_price || 0,
        item_min_wholesale_qty: editingItem.item_min_wholesale_qty || 0,
        opening_stock_quantity: editingItem.opening_stock_quantity || 0,
        opening_stock_price: editingItem.opening_stock_price || 0,
        item_min_stock_quantity: editingItem.item_min_stock_quantity || 0,
        item_location: editingItem.item_location || '',
        opening_store_id: matchedPrimaryStore,
        primary_rack_bin: matchedRack,
      });
      setBatchForm({
        store_id: matchedPrimaryStore,
        batch_number: '',
        mfg_date: '',
        expiry_date: '',
        available_qty: 0,
        sync_store_stock: true,
      });
    } else {
      setFormData({
        item_name: editingItem?.item_name || '',
        item_type: 1,
        item_code: '',
        item_hsn_sac_code: '',
        category_id: 1,
        base_unit_id: 1,
        secondary_unit_id: null,
        conversion_rate: 1.0,
        item_sale_unit_price: 0,
        item_purchase_unit_price: 0,
        item_tax_id: 1,
        item_tax_type: 1,
        item_mrp: 0,
        item_wholesale_price: 0,
        item_min_wholesale_qty: 0,
        opening_stock_quantity: 0,
        opening_stock_price: 0,
        item_min_stock_quantity: 0,
        item_location: '',
        opening_store_id: defaultStoreId,
        primary_rack_bin: '',
        opening_batch_number: '',
        opening_mfg_date: '',
        opening_expiry_date: '',
      });
      setOpeningSplits([
        {
          store_id: defaultStoreId,
          quantity: 0,
          rack_bin_location: '',
          batch_number: '',
          mfg_date: '',
          expiry_date: '',
        },
      ]);
    }

    setUseMultiWarehouseSplit(false);
    setShowAddBatchForm(false);
    setActiveTab('basic');
    setFormErrors({});
  }, [editingItem, isAddEditModalOpen, isExistingItem, defaultStoreId]);

  const itemBatches = useMemo(() => {
    if (!editingItemId) return [];
    return batches.filter((b) => b.item_id === editingItemId);
  }, [batches, editingItemId]);

  const generateBarcode = () => {
    const timestamp = Date.now().toString().slice(-6);
    const random = Math.floor(1000 + Math.random() * 9000);
    setFormData((prev) => ({ ...prev, item_code: `SKU-${timestamp}${random}` }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErrors({});

    const selectedStoreObj = stores.find((s) => s.store_id === (formData.opening_store_id || defaultStoreId));
    const payload: ItemInput = {
      ...formData,
      opening_store_id: formData.opening_store_id || defaultStoreId,
      item_location: (formData.primary_rack_bin || '').trim() || selectedStoreObj?.store_name || formData.item_location || '',
      opening_batches:
        !isExistingItem && formData.item_type === 1 && useMultiWarehouseSplit
          ? openingSplits.filter((s) => s.store_id > 0 && (s.quantity > 0 || s.batch_number || s.expiry_date))
          : undefined,
    };

    const validation = ItemSchema.safeParse(payload);
    if (!validation.success) {
      const errMap: Record<string, string> = {};
      for (const issue of validation.error.issues) {
        if (issue.path[0]) {
          errMap[String(issue.path[0])] = issue.message;
        }
      }
      setFormErrors(errMap);
      return;
    }

    const ok = await saveItem(payload);
    if (ok) {
      window.dispatchEvent(new CustomEvent('bgs:data-changed'));
    }
  };

  const handleSaveBatchInEdit = async () => {
    if (!editingItemId) return;
    const rawBatch = batchForm.batch_number.trim();
    const batchNum =
      rawBatch ||
      (batchForm.expiry_date
        ? `EXP-${batchForm.expiry_date.replace(/-/g, '')}`
        : `B-${editingItemId}-${Date.now().toString().slice(-4)}`);

    setBatchSaving(true);
    const saved = await upsertBatch({
      item_id: editingItemId,
      store_id: batchForm.store_id || defaultStoreId,
      batch_number: batchNum,
      mfg_date: batchForm.mfg_date || undefined,
      expiry_date: batchForm.expiry_date || undefined,
      mrp: formData.item_mrp || 0,
      purchase_price: formData.item_purchase_unit_price || 0,
      sale_price: formData.item_sale_unit_price || 0,
      available_qty: Math.max(0, Number(batchForm.available_qty) || 0),
      sync_store_stock: batchForm.sync_store_stock,
    });
    setBatchSaving(false);

    if (saved) {
      await Promise.all([loadBatches({ item_id: editingItemId }), loadItems(), loadStats()]);
      window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      setShowAddBatchForm(false);
      setBatchForm({
        store_id: formData.opening_store_id || defaultStoreId,
        batch_number: '',
        mfg_date: '',
        expiry_date: '',
        available_qty: 0,
        sync_store_stock: true,
      });
    }
  };

  const handleDeleteBatch = async (batchId: number) => {
    const ok = await deleteBatch(batchId);
    if (ok && editingItemId) {
      await loadBatches({ item_id: editingItemId });
      window.dispatchEvent(new CustomEvent('bgs:data-changed'));
    }
  };

  const baseUnitObj = units.find((u) => u.unit_id === formData.base_unit_id);
  const secondaryUnitObj = units.find((u) => u.unit_id === formData.secondary_unit_id);

  return (
    <Modal
      isOpen={isAddEditModalOpen}
      onClose={closeModal}
      title={isExistingItem ? 'Edit Item / Product' : 'Add New Item / Service'}
      size="xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-md">
            {error}
          </div>
        )}

        {/* Tab Header */}
        <div className="flex items-center gap-2 border-b border-border pb-2">
          <button
            type="button"
            onClick={() => setActiveTab('basic')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 ${
              activeTab === 'basic'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-secondary'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            Basic Details
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pricing')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 ${
              activeTab === 'pricing'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-secondary'
            }`}
          >
            <Percent className="w-3.5 h-3.5" />
            Pricing & Taxes
          </button>
          {formData.item_type === 1 && (
            <button
              type="button"
              onClick={() => setActiveTab('stock')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 ${
                activeTab === 'stock'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-secondary'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Inventory, Warehouses &amp; Batches
            </button>
          )}
        </div>

        {/* TAB 1: BASIC DETAILS */}
        {activeTab === 'basic' && (
          <div className="space-y-4">
            <div className="flex items-center gap-4 p-3 bg-secondary/30 rounded-lg border border-border">
              <span className="text-xs font-medium text-muted-foreground">Item Type:</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, item_type: 1 })}
                  className={`px-3 py-1 text-xs rounded-md font-semibold transition-colors ${
                    formData.item_type === 1
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary text-muted-foreground hover:bg-muted'
                  }`}
                >
                  Physical Product (Goods)
                </button>
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, item_type: 2 })}
                  className={`px-3 py-1 text-xs rounded-md font-semibold transition-colors ${
                    formData.item_type === 2
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary text-muted-foreground hover:bg-muted'
                  }`}
                >
                  Service / Labor
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <Input
                  label="Item / Service Name *"
                  placeholder="e.g. Wireless Ergonomic Mouse"
                  value={formData.item_name}
                  onChange={(e) => setFormData({ ...formData, item_name: e.target.value })}
                  error={formErrors.item_name}
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Category
                </label>
                <ModernSelect
                  value={formData.category_id}
                  onChange={(e) => setFormData({ ...formData, category_id: Number(e.target.value) })}
                  className="w-full px-3 py-1.5 text-sm rounded-md bg-secondary border border-border focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {categories.map((c) => (
                    <option key={c.category_id} value={c.category_id}>
                      {c.category_name}
                    </option>
                  ))}
                </ModernSelect>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-muted-foreground">Item Code / Barcode / SKU</label>
                  <button
                    type="button"
                    onClick={generateBarcode}
                    className="text-[11px] text-primary hover:underline flex items-center gap-1"
                  >
                    <Hash className="w-3 h-3" /> Auto Generate
                  </button>
                </div>
                <Input
                  placeholder="e.g. 890123456789"
                  value={formData.item_code || ''}
                  onChange={(e) => setFormData({ ...formData, item_code: e.target.value })}
                />
              </div>

              <div>
                <Input
                  label={formData.item_type === 1 ? 'HSN Code' : 'SAC Code'}
                  placeholder="e.g. 84713010"
                  value={formData.item_hsn_sac_code || ''}
                  onChange={(e) => setFormData({ ...formData, item_hsn_sac_code: e.target.value })}
                />
              </div>
            </div>

            <div className="p-3 bg-secondary/30 rounded-lg border border-border space-y-3">
              <span className="text-xs font-semibold text-foreground block">
                Units of Measurement &amp; Conversions
              </span>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Primary / Base Unit *
                  </label>
                  <ModernSelect
                    value={formData.base_unit_id}
                    onChange={(e) => setFormData({ ...formData, base_unit_id: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 text-sm rounded-md bg-secondary border border-border focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    {units.map((u) => (
                      <option key={u.unit_id} value={u.unit_id}>
                        {u.unit_name} ({u.unit_short_name})
                      </option>
                    ))}
                  </ModernSelect>
                </div>

                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Secondary Unit (Optional)
                  </label>
                  <ModernSelect
                    value={formData.secondary_unit_id || ''}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        secondary_unit_id: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="w-full px-3 py-1.5 text-sm rounded-md bg-secondary border border-border focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="">None (Single unit)</option>
                    {units
                      .filter((u) => u.unit_id !== formData.base_unit_id)
                      .map((u) => (
                        <option key={u.unit_id} value={u.unit_id}>
                          {u.unit_name} ({u.unit_short_name})
                        </option>
                      ))}
                  </ModernSelect>
                </div>

                {formData.secondary_unit_id && (
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Conversion Rate
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-mono text-muted-foreground">
                        1 {secondaryUnitObj?.unit_short_name || 'Sec'} =
                      </span>
                      <Input
                        type="number"
                        min="0.001"
                        step="0.001"
                        value={formData.conversion_rate || 1.0}
                        onChange={(e) =>
                          setFormData({ ...formData, conversion_rate: parseFloat(e.target.value) || 1.0 })
                        }
                      />
                      <span className="text-xs font-mono text-muted-foreground">
                        {baseUnitObj?.unit_short_name || 'Base'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PRICING & TAXES */}
        {activeTab === 'pricing' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Input
                label={`Sale Price (${getActiveCurrencySymbol()}) *`}
                type="number"
                step="0.01"
                min="0"
                value={formData.item_sale_unit_price || ''}
                onChange={(e) =>
                  setFormData({ ...formData, item_sale_unit_price: parseFloat(e.target.value) || 0 })
                }
              />

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Tax Type
                </label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, item_tax_type: 1 })}
                    className={`py-1.5 text-xs font-medium rounded-md border text-center transition-colors ${
                      formData.item_tax_type === 1
                        ? 'bg-primary/10 border-primary text-primary font-semibold'
                        : 'bg-secondary border-border text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    Tax Exclusive
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, item_tax_type: 2 })}
                    className={`py-1.5 text-xs font-medium rounded-md border text-center transition-colors ${
                      formData.item_tax_type === 2
                        ? 'bg-primary/10 border-primary text-primary font-semibold'
                        : 'bg-secondary border-border text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    Tax Inclusive
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  GST Tax Slab
                </label>
                <ModernSelect
                  value={formData.item_tax_id}
                  onChange={(e) => setFormData({ ...formData, item_tax_id: Number(e.target.value) })}
                  className="w-full px-3 py-1.5 text-sm rounded-md bg-secondary border border-border focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {taxCodes.map((t) => (
                    <option key={t.tax_code_id} value={t.tax_code_id}>
                      {t.tax_code_name} ({t.tax_rate}%)
                    </option>
                  ))}
                </ModernSelect>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Input
                label={`Purchase Price (${getActiveCurrencySymbol()})`}
                type="number"
                step="0.01"
                min="0"
                value={formData.item_purchase_unit_price || ''}
                onChange={(e) =>
                  setFormData({ ...formData, item_purchase_unit_price: parseFloat(e.target.value) || 0 })
                }
              />

              <Input
                label={`Maximum Retail Price (MRP ${getActiveCurrencySymbol()})`}
                type="number"
                step="0.01"
                min="0"
                value={formData.item_mrp || ''}
                onChange={(e) => setFormData({ ...formData, item_mrp: parseFloat(e.target.value) || 0 })}
              />

              <div className="grid grid-cols-2 gap-2">
                <Input
                  label={`Wholesale ${getActiveCurrencySymbol()}`}
                  type="number"
                  step="0.01"
                  min="0"
                  value={formData.item_wholesale_price || ''}
                  onChange={(e) =>
                    setFormData({ ...formData, item_wholesale_price: parseFloat(e.target.value) || 0 })
                  }
                />
                <Input
                  label="Min Qty"
                  type="number"
                  min="0"
                  value={formData.item_min_wholesale_qty || ''}
                  onChange={(e) =>
                    setFormData({ ...formData, item_min_wholesale_qty: parseFloat(e.target.value) || 0 })
                  }
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: INVENTORY, WAREHOUSES & BATCHES (GOODS ONLY) */}
        {activeTab === 'stock' && formData.item_type === 1 && (
          <div className="space-y-4">
            {/* Primary Company Warehouse Selection + Rack/Bin + Min Stock */}
            <div className="p-3.5 bg-secondary/25 rounded-xl border border-border space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Warehouse className="w-4 h-4 text-primary" />
                  Primary Warehouse &amp; Thresholds
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Synced directly with Inventory &rarr; Godowns &amp; Stores
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Select Company Warehouse *
                  </label>
                  <ModernSelect
                    value={formData.opening_store_id || defaultStoreId}
                    onChange={(e) => {
                      const sid = Number(e.target.value) || defaultStoreId;
                      const wbRack =
                        editingItem?.warehouse_breakdown?.find((b) => b.store_id === sid)?.rack_bin_location || '';
                      setFormData({
                        ...formData,
                        opening_store_id: sid,
                        primary_rack_bin: isExistingItem ? wbRack : formData.primary_rack_bin,
                      });
                    }}
                    className="w-full h-9 px-2.5 text-xs rounded-md bg-background border border-input text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    {stores.length === 0 ? (
                      <option value={1}>Main Warehouse / Store</option>
                    ) : (
                      stores.map((s) => {
                        const wbQty = isExistingItem
                          ? editingItem?.warehouse_breakdown?.find((b) => b.store_id === s.store_id)?.quantity ?? 0
                          : null;
                        return (
                          <option key={s.store_id} value={s.store_id}>
                            {s.store_name} ({s.store_code})
                            {s.is_default ? ' • Default' : ''}
                            {wbQty !== null ? ` — Stock: ${wbQty}` : ''}
                          </option>
                        );
                      })
                    )}
                  </ModernSelect>
                </div>

                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Rack / Shelf / Bin (Optional)
                  </label>
                  <div className="relative">
                    <MapPin className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      placeholder="e.g. Aisle-2 / Rack-04"
                      value={formData.primary_rack_bin || ''}
                      onChange={(e) => setFormData({ ...formData, primary_rack_bin: e.target.value })}
                      className="w-full h-9 pl-8 pr-2.5 text-xs rounded-md bg-background border border-input text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>

                <Input
                  label="Low Stock Alert Threshold"
                  type="number"
                  min="0"
                  placeholder="Alert when stock <="
                  value={formData.item_min_stock_quantity || ''}
                  onChange={(e) =>
                    setFormData({ ...formData, item_min_stock_quantity: parseFloat(e.target.value) || 0 })
                  }
                />
              </div>
            </div>

            {/* CREATE MODE: Opening Stock + Optional Multi-Warehouse / Batch Splits */}
            {!isExistingItem ? (
              <div className="p-3.5 bg-secondary/30 rounded-xl border border-border space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-foreground block">
                      Opening Stock &amp; Batch / Expiry Details (Optional)
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Allocate initial stock to one warehouse or split across multiple warehouses &amp; batches
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!useMultiWarehouseSplit) {
                        setOpeningSplits([
                          {
                            store_id: formData.opening_store_id || defaultStoreId,
                            quantity: formData.opening_stock_quantity || 0,
                            rack_bin_location: formData.primary_rack_bin || '',
                            batch_number: formData.opening_batch_number || '',
                            mfg_date: formData.opening_mfg_date || '',
                            expiry_date: formData.opening_expiry_date || '',
                          },
                        ]);
                      }
                      setUseMultiWarehouseSplit((v) => !v);
                    }}
                    className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                  >
                    <Boxes className="w-3.5 h-3.5" />
                    {useMultiWarehouseSplit ? 'Use Single Warehouse Opening' : '+ Split Across Warehouses / Batches'}
                  </button>
                </div>

                {!useMultiWarehouseSplit ? (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <Input
                        label="Opening Stock Quantity"
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={formData.opening_stock_quantity || ''}
                        onChange={(e) =>
                          setFormData({ ...formData, opening_stock_quantity: parseFloat(e.target.value) || 0 })
                        }
                      />

                      <Input
                        label={`Valuation Rate / At Price (${getActiveCurrencySymbol()})`}
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Defaults to Purchase/Sale price"
                        value={formData.opening_stock_price || ''}
                        onChange={(e) =>
                          setFormData({ ...formData, opening_stock_price: parseFloat(e.target.value) || 0 })
                        }
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                      <Input
                        label="Batch No. (Optional)"
                        placeholder="e.g. B-2026-01"
                        value={formData.opening_batch_number || ''}
                        onChange={(e) => setFormData({ ...formData, opening_batch_number: e.target.value })}
                      />
                      <div>
                        <label className="block text-xs font-medium text-muted-foreground mb-1">
                          MFG Date (Optional)
                        </label>
                        <input
                          type="date"
                          value={formData.opening_mfg_date || ''}
                          onChange={(e) => setFormData({ ...formData, opening_mfg_date: e.target.value })}
                          className="w-full h-9 px-2.5 text-xs rounded-md bg-background border border-input text-foreground font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-muted-foreground mb-1">
                          Expiry Date (Optional)
                        </label>
                        <input
                          type="date"
                          value={formData.opening_expiry_date || ''}
                          onChange={(e) => setFormData({ ...formData, opening_expiry_date: e.target.value })}
                          className="w-full h-9 px-2.5 text-xs rounded-md bg-background border border-input text-foreground font-mono"
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-12 gap-2 text-[10px] font-bold uppercase text-muted-foreground px-1">
                      <div className="col-span-3">Warehouse</div>
                      <div className="col-span-2">Qty</div>
                      <div className="col-span-2">Batch #</div>
                      <div className="col-span-2">Expiry Date</div>
                      <div className="col-span-2">Rack / Bin</div>
                      <div className="col-span-1"></div>
                    </div>
                    {openingSplits.map((sp, sIdx) => (
                      <div key={sIdx} className="grid grid-cols-12 gap-2 items-center">
                        <div className="col-span-3">
                          <ModernSelect
                            value={sp.store_id}
                            onChange={(e) => {
                              const next = [...openingSplits];
                              next[sIdx] = { ...next[sIdx], store_id: Number(e.target.value) || defaultStoreId };
                              setOpeningSplits(next);
                            }}
                            className="w-full h-8 px-2 text-xs rounded-md bg-background border border-input"
                          >
                            {stores.map((s) => (
                              <option key={s.store_id} value={s.store_id}>
                                {s.store_name}
                              </option>
                            ))}
                          </ModernSelect>
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={sp.quantity || ''}
                            placeholder="0"
                            onChange={(e) => {
                              const next = [...openingSplits];
                              next[sIdx] = { ...next[sIdx], quantity: parseFloat(e.target.value) || 0 };
                              setOpeningSplits(next);
                            }}
                            className="w-full h-8 px-2 text-xs rounded-md bg-background border border-input font-mono text-right"
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="text"
                            value={sp.batch_number || ''}
                            placeholder="Batch #"
                            onChange={(e) => {
                              const next = [...openingSplits];
                              next[sIdx] = { ...next[sIdx], batch_number: e.target.value };
                              setOpeningSplits(next);
                            }}
                            className="w-full h-8 px-2 text-xs rounded-md bg-background border border-input font-mono"
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="date"
                            value={sp.expiry_date || ''}
                            onChange={(e) => {
                              const next = [...openingSplits];
                              next[sIdx] = { ...next[sIdx], expiry_date: e.target.value };
                              setOpeningSplits(next);
                            }}
                            className="w-full h-8 px-1.5 text-xs rounded-md bg-background border border-input font-mono"
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="text"
                            value={sp.rack_bin_location || ''}
                            placeholder="Rack"
                            onChange={(e) => {
                              const next = [...openingSplits];
                              next[sIdx] = { ...next[sIdx], rack_bin_location: e.target.value };
                              setOpeningSplits(next);
                            }}
                            className="w-full h-8 px-2 text-xs rounded-md bg-background border border-input"
                          />
                        </div>
                        <div className="col-span-1 text-right">
                          <button
                            type="button"
                            disabled={openingSplits.length <= 1}
                            onClick={() => setOpeningSplits(openingSplits.filter((_, i) => i !== sIdx))}
                            className="p-1 text-muted-foreground hover:text-rose-500 disabled:opacity-25"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setOpeningSplits([
                            ...openingSplits,
                            {
                              store_id: stores[1]?.store_id || defaultStoreId,
                              quantity: 0,
                              rack_bin_location: '',
                              batch_number: '',
                              mfg_date: '',
                              expiry_date: '',
                            },
                          ])
                        }
                        className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Another Warehouse / Batch Row
                      </button>
                      <span className="text-xs font-mono font-bold text-foreground">
                        Total Opening Qty:{' '}
                        {openingSplits.reduce((sum, s) => sum + (Number(s.quantity) || 0), 0)}{' '}
                        {baseUnitObj?.unit_short_name || ''}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* EDIT MODE: Live Multi-Warehouse Breakdown + Per-Warehouse Batch & Expiry Manager */
              <div className="space-y-3">
                {/* Per-Warehouse Stock Matrix */}
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="px-3.5 py-2 bg-secondary/40 border-b border-border flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Warehouse className="w-3.5 h-3.5 text-primary" />
                      Stock Across Company Warehouses
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingItem) openAdjustStockModal(editingItem);
                      }}
                      className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                    >
                      <SlidersHorizontal className="w-3 h-3" /> Adjust Warehouse Stock
                    </button>
                  </div>
                  <div className="divide-y divide-border/60 max-h-36 overflow-y-auto">
                    {stores.map((s) => {
                      const wb = editingItem?.warehouse_breakdown?.find((b) => b.store_id === s.store_id);
                      const qty = wb?.quantity ?? 0;
                      const isPrimarySelected = (formData.opening_store_id || defaultStoreId) === s.store_id;
                      return (
                        <div
                          key={s.store_id}
                          onClick={() =>
                            setFormData({
                              ...formData,
                              opening_store_id: s.store_id,
                              primary_rack_bin: wb?.rack_bin_location || '',
                            })
                          }
                          className={`px-3.5 py-2 flex items-center justify-between text-xs cursor-pointer transition-colors ${
                            isPrimarySelected ? 'bg-primary/10' : 'hover:bg-secondary/40'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-foreground truncate">{s.store_name}</span>
                            <Badge variant="outline" className="text-[10px] font-mono">
                              {s.store_code}
                            </Badge>
                            {isPrimarySelected && (
                              <Badge variant="default" className="text-[10px]">
                                Primary Selected
                              </Badge>
                            )}
                            {wb?.rack_bin_location && (
                              <span className="text-[10px] text-muted-foreground font-mono">
                                • {wb.rack_bin_location}
                              </span>
                            )}
                          </div>
                          <span
                            className={`font-mono font-bold ${
                              qty > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'
                            }`}
                          >
                            {qty} {baseUnitObj?.unit_short_name || 'PCS'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Per-Warehouse Batches & Expiry Section */}
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="px-3.5 py-2 bg-secondary/40 border-b border-border flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Boxes className="w-3.5 h-3.5 text-primary" />
                      Batches &amp; Expiry Dates by Warehouse ({itemBatches.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAddBatchForm((v) => !v)}
                      className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {showAddBatchForm ? 'Cancel' : 'Add Batch / Expiry'}
                    </button>
                  </div>

                  {showAddBatchForm && (
                    <div className="p-3 bg-secondary/20 border-b border-border space-y-2.5 text-xs">
                      <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
                        <div className="md:col-span-2">
                          <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                            Warehouse *
                          </label>
                          <ModernSelect
                            value={batchForm.store_id}
                            onChange={(e) => setBatchForm({ ...batchForm, store_id: Number(e.target.value) || 1 })}
                            className="w-full h-8 px-2 text-xs rounded-md bg-background border border-input"
                          >
                            {stores.map((s) => (
                              <option key={s.store_id} value={s.store_id}>
                                {s.store_name}
                              </option>
                            ))}
                          </ModernSelect>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                            Batch #
                          </label>
                          <input
                            type="text"
                            placeholder="Auto if blank"
                            value={batchForm.batch_number}
                            onChange={(e) => setBatchForm({ ...batchForm, batch_number: e.target.value })}
                            className="w-full h-8 px-2 text-xs rounded-md bg-background border border-input font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                            Expiry Date
                          </label>
                          <input
                            type="date"
                            value={batchForm.expiry_date}
                            onChange={(e) => setBatchForm({ ...batchForm, expiry_date: e.target.value })}
                            className="w-full h-8 px-2 text-xs rounded-md bg-background border border-input font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                            Batch Qty
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={batchForm.available_qty || ''}
                            placeholder="0"
                            onChange={(e) =>
                              setBatchForm({ ...batchForm, available_qty: parseFloat(e.target.value) || 0 })
                            }
                            className="w-full h-8 px-2 text-xs rounded-md bg-background border border-input font-mono text-right"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={batchForm.sync_store_stock}
                            onChange={(e) => setBatchForm({ ...batchForm, sync_store_stock: e.target.checked })}
                            className="rounded border-border"
                          />
                          <span>Also add this Qty to selected Warehouse Stock</span>
                        </label>
                        <Button
                          type="button"
                          size="sm"
                          disabled={batchSaving}
                          onClick={handleSaveBatchInEdit}
                          className="h-7 px-3 text-xs"
                        >
                          {batchSaving ? 'Saving...' : 'Save Batch'}
                        </Button>
                      </div>
                    </div>
                  )}

                  {itemBatches.length === 0 ? (
                    <div className="p-4 text-center text-xs text-muted-foreground">
                      No batches logged yet. Add a batch above or record Batch &amp; Expiry Date on Purchase Bills.
                    </div>
                  ) : (
                    <div className="divide-y divide-border/60 max-h-36 overflow-y-auto">
                      {itemBatches.map((b) => (
                        <div key={b.batch_id} className="px-3.5 py-2 flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono font-bold text-foreground">{b.batch_number}</span>
                            <span className="text-muted-foreground truncate">• {b.store_name || 'Main Warehouse'}</span>
                            {b.expiry_date && (
                              <span className="font-mono text-[11px] text-muted-foreground">
                                • Exp: {b.expiry_date}
                              </span>
                            )}
                            {b.expiry_status === 'expired' ? (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-500/10 text-rose-500">
                                <AlertTriangle className="w-2.5 h-2.5" /> Expired
                              </span>
                            ) : b.expiry_status === 'expiring_soon' ? (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-500">
                                <Clock className="w-2.5 h-2.5" /> {b.days_to_expiry}d
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-500">
                                <ShieldCheck className="w-2.5 h-2.5" /> OK
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="font-mono font-bold text-foreground">{b.available_qty}</span>
                            <button
                              type="button"
                              onClick={() => handleDeleteBatch(b.batch_id)}
                              className="text-muted-foreground hover:text-rose-500"
                              title="Remove Batch"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer Buttons */}
        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <Button variant="outline" type="button" onClick={closeModal}>
            Cancel
          </Button>
          <Button type="submit" disabled={isLoading} className="gap-1.5">
            <Check className="w-4 h-4" />
            {isExistingItem ? 'Update Item' : 'Save Item'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
