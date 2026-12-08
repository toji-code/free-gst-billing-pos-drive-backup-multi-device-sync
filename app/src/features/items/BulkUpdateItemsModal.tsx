import React, { useState } from 'react';
import { Layers, X, CheckSquare, Square, Percent, Tag, SlidersHorizontal, Check } from 'lucide-react';
import { Item, ItemCategory } from '../../types/item';
import { TaxCode } from '../../types/tax';
import { Button } from '../../components/ui/button';
import { useItemStore } from '../../store/item.store';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';

interface BulkUpdateItemsModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: Item[];
  categories: ItemCategory[];
  taxes: TaxCode[];
  onUpdated: () => void;
}

export const BulkUpdateItemsModal: React.FC<BulkUpdateItemsModalProps> = ({
  isOpen,
  onClose,
  items,
  categories,
  taxes,
  onUpdated,
}) => {
  useActiveCurrencySymbol();
  useEscapeKeyDismiss(isOpen, onClose);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | undefined>(undefined);
  const [selectedTaxId, setSelectedTaxId] = useState<number | undefined>(undefined);
  const [selectedTaxRate, setSelectedTaxRate] = useState<number | undefined>(undefined);
  const [priceAdjType, setPriceAdjType] = useState<'NONE' | 'PERCENT_INCREASE' | 'PERCENT_DECREASE' | 'FLAT_SET'>('NONE');
  const [priceAdjValue, setPriceAdjValue] = useState<number>(0);
  const [updating, setUpdating] = useState(false);

  if (!isOpen) return null;

  const toggleSelectAll = () => {
    if (selectedIds.length === items.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((i) => i.item_id || i.id || 0).filter(Boolean));
    }
  };

  const toggleItem = (id: number) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((x) => x !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const handleApply = async () => {
    if (selectedIds.length === 0) {
      alert('Please select at least one item to update.');
      return;
    }

    if (
      selectedCategoryId === undefined &&
      selectedTaxId === undefined &&
      selectedTaxRate === undefined &&
      priceAdjType === 'NONE'
    ) {
      alert('Please select at least one field to update (Category, Tax Rate, or Price Adjustment).');
      return;
    }

    setUpdating(true);
    try {
      const payload: any = {
        item_ids: selectedIds,
      };

      if (selectedCategoryId !== undefined) {
        payload.category_id = selectedCategoryId;
      }

      if (selectedTaxId !== undefined) {
        payload.tax_code_id = selectedTaxId;
      } else if (selectedTaxRate !== undefined) {
        payload.tax_rate = selectedTaxRate;
      }

      if (priceAdjType !== 'NONE' && priceAdjValue > 0) {
        payload.price_adjustment_type = priceAdjType;
        payload.price_adjustment_value = priceAdjValue;
      }

      const res = await window.api.bulkUpdateItems(payload);
      if (res.success) {
        alert(`Successfully updated ${res.updated_count} items!`);
        onUpdated();
        onClose();
      } else {
        alert(`Bulk update failed: ${res.error}`);
      }
    } catch (err: any) {
      console.error('Bulk update error:', err);
      alert('Failed to execute bulk update.');
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-3xl flex flex-col max-h-[85vh] overflow-hidden text-foreground"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border bg-muted/40">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-primary" />
            <h2 className="text-base font-bold">Update Items in Bulk</h2>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-muted rounded-md text-muted-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 grid grid-cols-1 md:grid-cols-12 gap-4 overflow-y-auto flex-1">
          {/* Left: Item Selection List */}
          <div className="md:col-span-6 border border-border rounded-lg p-3 flex flex-col bg-background">
            <div className="flex items-center justify-between pb-2 border-b border-border mb-2">
              <span className="text-xs font-bold text-foreground">
                Select Items ({selectedIds.length}/{items.length})
              </span>
              <button
                onClick={toggleSelectAll}
                className="text-xs text-primary font-semibold hover:underline flex items-center gap-1"
              >
                {selectedIds.length === items.length ? (
                  <>
                    <CheckSquare className="w-3.5 h-3.5" /> Deselect All
                  </>
                ) : (
                  <>
                    <Square className="w-3.5 h-3.5" /> Select All
                  </>
                )}
              </button>
            </div>

            <div className="overflow-y-auto flex-1 max-h-80 space-y-1 pr-1">
              {items.map((item) => {
                const id = item.item_id || item.id || 0;
                const isSelected = selectedIds.includes(id);
                return (
                  <div
                    key={id}
                    onClick={() => toggleItem(id)}
                    className={`flex items-center justify-between p-2 rounded-md cursor-pointer text-xs transition-all ${
                      isSelected
                        ? 'bg-primary/10 border border-primary/30 text-foreground font-semibold'
                        : 'hover:bg-muted text-muted-foreground border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        className="rounded border-border text-primary"
                      />
                      <span className="truncate">{item.item_name}</span>
                    </div>
                    <span className="text-[11px] shrink-0 font-mono">{getActiveCurrencySymbol()}{item.item_sale_unit_price}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Bulk Action Controls */}
          <div className="md:col-span-6 space-y-4">
            <div className="bg-secondary/40 p-3 rounded-lg border border-border space-y-3">
              <h3 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-primary" /> Update Category
              </h3>
              <ModernSelect
                value={selectedCategoryId ?? ''}
                onChange={(e) => setSelectedCategoryId(e.target.value ? Number(e.target.value) : undefined)}
                className="w-full text-xs px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
              >
                <option value="">-- Leave Unchanged --</option>
                {categories.map((c) => (
                  <option key={c.category_id} value={c.category_id}>
                    {c.category_name}
                  </option>
                ))}
              </ModernSelect>
            </div>

            <div className="bg-secondary/40 p-3 rounded-lg border border-border space-y-3">
              <h3 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Percent className="w-4 h-4 text-primary" /> Update Tax Slab (GST %)
              </h3>
              {taxes.length > 0 ? (
                <ModernSelect
                  value={selectedTaxId ?? ''}
                  onChange={(e) => setSelectedTaxId(e.target.value ? Number(e.target.value) : undefined)}
                  className="w-full text-xs px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
                >
                  <option value="">-- Leave Unchanged --</option>
                  {taxes.map((t) => (
                    <option key={t.tax_code_id} value={t.tax_code_id}>
                      {t.tax_code_name} ({t.tax_rate}%)
                    </option>
                  ))}
                </ModernSelect>
              ) : (
                <ModernSelect
                  value={selectedTaxRate ?? ''}
                  onChange={(e) => setSelectedTaxRate(e.target.value ? Number(e.target.value) : undefined)}
                  className="w-full text-xs px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
                >
                  <option value="">-- Leave Unchanged --</option>
                  <option value="0">0% (Exempt / Nil)</option>
                  <option value="5">5% GST</option>
                  <option value="12">12% GST</option>
                  <option value="18">18% GST</option>
                  <option value="28">28% GST</option>
                </ModernSelect>
              )}
            </div>

            <div className="bg-secondary/40 p-3 rounded-lg border border-border space-y-3">
              <h3 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-primary" /> Adjust Sales Price
              </h3>
              <div className="space-y-2">
                <ModernSelect
                  value={priceAdjType}
                  onChange={(e) => setPriceAdjType(e.target.value as any)}
                  className="w-full text-xs px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
                >
                  <option value="NONE">-- No Price Adjustment --</option>
                  <option value="PERCENT_INCREASE">Increase by % (+X%)</option>
                  <option value="PERCENT_DECREASE">Discount / Decrease by % (-X%)</option>
                  <option value="FLAT_SET">Set Fixed Flat Price ({getActiveCurrencySymbol()})</option>
                </ModernSelect>

                {priceAdjType !== 'NONE' && (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      placeholder={priceAdjType === 'FLAT_SET' ? 'Enter flat price' : 'Enter percentage %'}
                      value={priceAdjValue || ''}
                      onChange={(e) => setPriceAdjValue(Number(e.target.value))}
                      className="w-full text-xs px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-border flex items-center justify-between bg-muted/20">
          <span className="text-xs text-muted-foreground font-medium">
            {selectedIds.length} item(s) selected
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose} className="text-xs">
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleApply}
              disabled={updating || selectedIds.length === 0}
              className="text-xs"
            >
              <Check className="w-3.5 h-3.5 mr-1" />
              {updating ? 'Updating...' : 'Apply Bulk Changes'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
