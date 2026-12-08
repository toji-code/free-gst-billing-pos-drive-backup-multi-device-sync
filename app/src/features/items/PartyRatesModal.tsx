import React, { useEffect, useState } from 'react';
import { Tag, X, Plus, Trash2, Check, UserCheck } from 'lucide-react';
import { Item } from '../../types/item';
import { Party } from '../../types/party';
import { Button } from '../../components/ui/button';
import { usePartyStore } from '../../store/party.store';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';

interface PartyRatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: Item[];
}

export const PartyRatesModal: React.FC<PartyRatesModalProps> = ({ isOpen, onClose, items }) => {
  useActiveCurrencySymbol();
  useEscapeKeyDismiss(isOpen, onClose);
  const { parties, loadParties } = usePartyStore();
  const [selectedPartyId, setSelectedPartyId] = useState<number | null>(null);
  const [partyRates, setPartyRates] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // Add new rate form
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null);
  const [customRate, setCustomRate] = useState<number>(0);

  useEffect(() => {
    if (isOpen) {
      loadParties();
    }
  }, [isOpen, loadParties]);

  useEffect(() => {
    if (parties.length > 0 && !selectedPartyId) {
      setSelectedPartyId(parties[0]?.name_id ?? null);
    }
  }, [parties, selectedPartyId]);

  const loadRatesForParty = async (partyId: number) => {
    setLoading(true);
    try {
      const res = await window.api.listPartyRates(partyId);
      if (res.success && res.rates) {
        setPartyRates(res.rates);
      }
    } catch (err) {
      console.error('Load party rates error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedPartyId) {
      loadRatesForParty(selectedPartyId);
    }
  }, [selectedPartyId]);

  if (!isOpen) return null;

  const handleAddRate = async () => {
    if (!selectedPartyId || !selectedItemId || customRate <= 0) {
      alert('Please select a party, item, and valid custom price.');
      return;
    }

    try {
      const res = await window.api.setPartyRate(selectedPartyId, selectedItemId, customRate);
      if (res.success) {
        await loadRatesForParty(selectedPartyId);
        setSelectedItemId(null);
        setCustomRate(0);
      }
    } catch (err) {
      console.error('Save rate error:', err);
    }
  };

  const handleDeleteRate = async (itemId: number) => {
    if (!selectedPartyId) return;
    try {
      const res = await window.api.deletePartyRate(selectedPartyId, itemId);
      if (res.success) {
        await loadRatesForParty(selectedPartyId);
      }
    } catch (err) {
      console.error('Delete rate error:', err);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[85vh] overflow-hidden text-foreground"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border bg-muted/40">
          <div className="flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-primary" />
            <h2 className="text-base font-bold">Party-Wise Custom Item Rates</h2>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-muted rounded-md text-muted-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          {/* Party Selector */}
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">
              Select Customer / Party
            </label>
            <ModernSelect
              value={selectedPartyId || ''}
              onChange={(e) => setSelectedPartyId(Number(e.target.value))}
              className="w-full text-xs px-3 py-2 border border-border rounded-md bg-background text-foreground"
            >
              {parties.map((p) => (
                <option key={p.name_id} value={p.name_id}>
                  {p.full_name} {p.phone_number ? `(${p.phone_number})` : ''}
                </option>
              ))}
            </ModernSelect>
          </div>

          {/* Add Custom Rate Form */}
          <div className="bg-secondary/40 p-3 rounded-lg border border-border grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-6">
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                Item
              </label>
              <ModernSelect
                value={selectedItemId || ''}
                onChange={(e) => setSelectedItemId(Number(e.target.value))}
                className="w-full text-xs px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground"
              >
                <option value="">-- Choose Item --</option>
                {items.map((i) => (
                  <option key={i.item_id || i.id} value={i.item_id || i.id}>
                    {i.item_name} (Std: {getActiveCurrencySymbol()}{i.item_sale_unit_price})
                  </option>
                ))}
              </ModernSelect>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                Special Contract Rate ({getActiveCurrencySymbol()})
              </label>
              <input
                type="number"
                value={customRate || ''}
                onChange={(e) => setCustomRate(Number(e.target.value))}
                placeholder="0.00"
                className="w-full text-xs px-2.5 py-1.5 border border-border rounded-md bg-background text-foreground font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <Button
                variant="primary"
                size="sm"
                onClick={handleAddRate}
                className="w-full text-xs h-8"
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> Add
              </Button>
            </div>
          </div>

          {/* Table of Custom Rates */}
          <div className="border border-border rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-secondary/60 text-muted-foreground border-b border-border">
                <tr>
                  <th className="py-2 px-3">Item Name</th>
                  <th className="py-2 px-3 text-right">Standard Rate</th>
                  <th className="py-2 px-3 text-right">Custom Party Rate</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {partyRates.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-muted-foreground">
                      No custom contracted rates set for this party. Standard catalog rates apply.
                    </td>
                  </tr>
                ) : (
                  partyRates.map((r) => (
                    <tr key={r.item_id} className="hover:bg-muted/50">
                      <td className="py-2 px-3 font-medium">{r.item_name}</td>
                      <td className="py-2 px-3 text-right font-mono text-muted-foreground">
                        {getActiveCurrencySymbol()}{Number(r.item_sale_unit_price ?? r.sales_price ?? 0).toFixed(2)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-primary">
                        {getActiveCurrencySymbol()}{Number(r.custom_rate).toFixed(2)}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          onClick={() => handleDeleteRate(r.item_id)}
                          className="p-1 text-red-500 hover:text-red-700 hover:bg-red-50 rounded"
                          title="Remove custom rate"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-border flex justify-end bg-muted/20">
          <Button variant="outline" size="sm" onClick={onClose} className="text-xs">
            Done
          </Button>
        </div>
      </div>
    </div>
  );
};
