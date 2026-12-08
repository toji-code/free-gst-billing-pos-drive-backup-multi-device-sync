import React, { useState, useMemo } from 'react';
import { Search, X, Package, Check, AlertCircle, Plus } from 'lucide-react';
import { Item } from '../../types/item';
import { useKeyboardListNav } from '../../hooks/useKeyboardListNav';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';

interface ItemCatalogModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: Item[];
  onSelectItem: (item: Item, quantity?: number) => void;
  title?: string;
  isPurchaseContext?: boolean;
}

export const ItemCatalogModal: React.FC<ItemCatalogModalProps> = ({
  isOpen,
  onClose,
  items,
  onSelectItem,
  title = 'Select Item from Inventory',
  isPurchaseContext = false,
}) => {
  useActiveCurrencySymbol();
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const categories = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => {
      if (it.category_name) set.add(it.category_name);
    });
    return ['ALL', ...Array.from(set)];
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchesCategory =
        selectedCategory === 'ALL' || item.category_name === selectedCategory;

      if (!matchesCategory) return false;

      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        item.item_name.toLowerCase().includes(q) ||
        (item.item_code && item.item_code.toLowerCase().includes(q)) ||
        (item.item_hsn_sac_code && item.item_hsn_sac_code.toLowerCase().includes(q))
      );
    });
  }, [items, query, selectedCategory]);

  const {
    highlightedIndex: kbRowIdx,
    setHighlightedIndex: setKbRowIdx,
    setRowRef: setKbRowRef,
    handleKeyDown: handleSearchKeyDown,
  } = useKeyboardListNav({
    items: filteredItems,
    isOpen,
    initialIndex: 0,
    onSelect: (item) => {
      onSelectItem(item);
      onClose();
    },
    onEscape: onClose,
  });

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-primary/10 text-primary rounded-xl">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-800 text-base">{title}</h3>
              <p className="text-xs text-slate-500">
                {filteredItems.length} items available in catalog
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200/50 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter bar */}
        <div className="p-4 border-b border-slate-100 bg-white space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search by Item Name, Barcode/SKU, or HSN Code..."
              className="w-full pl-10 pr-4 py-2 text-sm border border-slate-200 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all shadow-sm"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="absolute right-3 top-2.5 text-xs text-slate-400 hover:text-slate-600"
              >
                Clear
              </button>
            )}
          </div>

          {categories.length > 2 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
              <span className="text-slate-400 font-medium mr-1 shrink-0">Category:</span>
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1 rounded-full font-medium transition-all shrink-0 ${
                    selectedCategory === cat
                      ? 'bg-primary text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Table list */}
        <div className="overflow-y-auto flex-1 p-4">
          {filteredItems.length === 0 ? (
            <div className="py-12 text-center text-slate-500 space-y-2">
              <Package className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="font-semibold text-slate-700">No items found</p>
              <p className="text-xs text-slate-400">Try adjusting your search query or category filter</p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3">Item Name</th>
                    <th className="py-2.5 px-3">Code / Barcode</th>
                    <th className="py-2.5 px-3 text-right">Sale Price</th>
                    <th className="py-2.5 px-3 text-right">MRP</th>
                    <th className="py-2.5 px-3 text-right">Purchase Price</th>
                    <th className="py-2.5 px-3 text-center">Stock</th>
                    <th className="py-2.5 px-3 text-center">Tax</th>
                    <th className="py-2.5 px-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map((item, rowIdx) => {
                    const stock = item.item_stock_quantity || 0;
                    const inStock = stock > 0;
                    const isKbActive = kbRowIdx === rowIdx;

                    return (
                      <tr
                        key={item.item_id || item.id}
                        ref={setKbRowRef(rowIdx)}
                        onMouseEnter={() => setKbRowIdx(rowIdx)}
                        onClick={() => {
                          onSelectItem(item);
                          onClose();
                        }}
                        className={`hover:bg-primary/5 cursor-pointer transition-colors group ${
                          isKbActive ? 'bg-primary/10' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-800 group-hover:text-primary">
                            {item.item_name}
                          </div>
                          {item.category_name && (
                            <div className="text-[10px] text-slate-400">{item.category_name}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-500">
                          {item.item_code || '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-800">
                          {getActiveCurrencySymbol()} {(item.item_sale_unit_price || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-500">
                          {getActiveCurrencySymbol()} {(item.item_mrp || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-500">
                          <span className="bg-slate-100 px-1.5 py-0.5 rounded text-[11px] font-medium">
                            {getActiveCurrencySymbol()} {(item.item_purchase_unit_price || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {inStock ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                              {stock} {item.base_unit_name || item.base_unit_short_name || 'PCS'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">
                              0 {item.base_unit_name || 'PCS'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center text-slate-600 font-medium">
                          {item.tax_rate ? `${item.tax_rate}%` : '0%'}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectItem(item);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-primary text-white font-semibold rounded-lg hover:bg-primary-hover shadow-sm transition-all text-xs"
                          >
                            <Plus className="w-3.5 h-3.5" /> Select
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer info */}
        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs text-slate-500">
          <span>Click any row or button to add item to your invoice.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg border border-slate-300 font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
