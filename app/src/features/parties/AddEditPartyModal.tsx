import React, { useEffect, useState } from 'react';
import { usePartyStore } from '../../store/party.store';
import { PartyInput, PartySchema } from '../../types/party';
import { GST_STATES, normalizeGstState, stateLabelFromGstin } from '../../utils/gst-states';
import { Modal } from '../../components/ui/modal';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { Building2, Check, UserPlus } from 'lucide-react';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';

export const AddEditPartyModal: React.FC = () => {
  useActiveCurrencySymbol();
  const { isAddEditModalOpen, editingParty, closeModal, saveParty, groups, loadGroups, isLoading, error } =
    usePartyStore();

  const [formData, setFormData] = useState<PartyInput>({
    full_name: '',
    phone_number: '',
    email: '',
    name_type: 1, // 1=Customer
    gst_type: 'Unregistered',
    name_gstin_number: '',
    name_state: '29-Karnataka',
    address: '',
    pincode: '',
    name_shipping_address: '',
    name_shipping_pincode: '',
    opening_balance: 0,
    opening_balance_type: 'to_receive',
    credit_limit_enabled: 0,
    credit_limit: 0,
    party_group_id: 1,
  });

  const [sameAsBilling, setSameAsBilling] = useState(true);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    if (editingParty) {
      setFormData({
        full_name: editingParty.full_name || '',
        phone_number: editingParty.phone_number || '',
        email: editingParty.email || '',
        name_type: editingParty.name_type || 1,
        gst_type: editingParty.gst_type || 'Unregistered',
        name_gstin_number: editingParty.name_gstin_number || '',
        name_state: normalizeGstState(editingParty.name_state, editingParty.name_gstin_number) || '29-Karnataka',
        address: editingParty.address || '',
        pincode: editingParty.pincode || '',
        name_shipping_address: editingParty.name_shipping_address || '',
        name_shipping_pincode: editingParty.name_shipping_pincode || '',
        opening_balance: editingParty.opening_balance || 0,
        opening_balance_type: editingParty.opening_balance_type || 'to_receive',
        credit_limit_enabled: editingParty.credit_limit_enabled || 0,
        credit_limit: editingParty.credit_limit || 0,
        party_group_id: editingParty.party_group_id || 1,
      });
      setSameAsBilling(
        !editingParty.name_shipping_address ||
          editingParty.name_shipping_address === editingParty.address
      );
    } else {
      setFormData({
        full_name: '',
        phone_number: '',
        email: '',
        name_type: 1,
        gst_type: 'Unregistered',
        name_gstin_number: '',
        name_state: '29-Karnataka',
        address: '',
        pincode: '',
        name_shipping_address: '',
        name_shipping_pincode: '',
        opening_balance: 0,
        opening_balance_type: 'to_receive',
        credit_limit_enabled: 0,
        credit_limit: 0,
        party_group_id: 1,
      });
      setSameAsBilling(true);
    }
    setFormErrors({});
  }, [editingParty, isAddEditModalOpen]);

  const handleGstinChange = (gstin: string) => {
    const cleanGstin = gstin.toUpperCase().trim();
    const detectedState = stateLabelFromGstin(cleanGstin);

    setFormData((prev) => ({
      ...prev,
      name_gstin_number: cleanGstin,
      name_state: detectedState || prev.name_state,
      gst_type: cleanGstin.length > 0 ? (prev.gst_type === 'Unregistered' ? 'Regular' : prev.gst_type) : 'Unregistered',
    }));
  };

  const handleAddressChange = (address: string) => {
    setFormData((prev) => ({
      ...prev,
      address,
      name_shipping_address: sameAsBilling ? address : prev.name_shipping_address,
    }));
  };

  const handlePincodeChange = (pincode: string) => {
    setFormData((prev) => ({
      ...prev,
      pincode,
      name_shipping_pincode: sameAsBilling ? pincode : prev.name_shipping_pincode,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErrors({});

    const submitData = {
      ...formData,
      name_shipping_address: sameAsBilling ? formData.address : formData.name_shipping_address,
      name_shipping_pincode: sameAsBilling ? formData.pincode : formData.name_shipping_pincode,
    };

    const validation = PartySchema.safeParse(submitData);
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

    await saveParty(submitData);
  };

  return (
    <Modal
      isOpen={isAddEditModalOpen}
      onClose={closeModal}
      title={editingParty ? 'Edit Party' : 'Add New Party'}
      size="xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-md">
            {error}
          </div>
        )}

        {/* Basic Row: Name, Phone, Type */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Input
            label="Party Name *"
            placeholder="e.g. Acme Enterprises"
            value={formData.full_name}
            onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
            error={formErrors.full_name}
            autoFocus
          />

          <Input
            label="Phone / Mobile"
            placeholder="10-digit number"
            value={formData.phone_number || ''}
            onChange={(e) => setFormData({ ...formData, phone_number: e.target.value.replace(/\D/g, '').slice(0, 10) })}
            error={formErrors.phone_number}
          />

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Party Type
            </label>
            <ModernSelect
              value={formData.name_type}
              onChange={(e) => setFormData({ ...formData, name_type: Number(e.target.value) })}
              className="w-full px-3 py-1.5 text-sm rounded-md bg-secondary border border-border focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value={1}>Customer</option>
              <option value={2}>Supplier</option>
              <option value={3}>Both (Customer & Supplier)</option>
            </ModernSelect>
          </div>
        </div>

        {/* Taxation Row: GST Type, GSTIN, State */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              GST Registration Type
            </label>
            <ModernSelect
              value={formData.gst_type}
              onChange={(e) => setFormData({ ...formData, gst_type: e.target.value as any })}
              className="w-full px-3 py-1.5 text-sm rounded-md bg-secondary border border-border focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="Unregistered">Unregistered Consumer</option>
              <option value="Regular">Registered Regular</option>
              <option value="Composition">Registered Composition</option>
              <option value="Overseas">Overseas / SEZ</option>
            </ModernSelect>
          </div>

          <Input
            label="GSTIN Number"
            placeholder="e.g. 29ABCDE1234F1Z5"
            value={formData.name_gstin_number || ''}
            onChange={(e) => handleGstinChange(e.target.value)}
            error={formErrors.name_gstin_number}
          />

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              State (for GST determination) *
            </label>
            <ModernSelect
              value={normalizeGstState(formData.name_state, formData.name_gstin_number) || '29-Karnataka'}
              onChange={(e) => setFormData({ ...formData, name_state: e.target.value })}
              className="w-full px-3 py-1.5 text-sm rounded-md bg-secondary border border-border focus:outline-none focus:ring-1 focus:ring-primary"
            >
              {GST_STATES.map((st) => (
                <option key={st.code} value={st.label}>
                  {st.label}
                </option>
              ))}
            </ModernSelect>
          </div>
        </div>

        {/* Contact & Group Row: Email, Party Group */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input
            label="Email Address"
            type="email"
            placeholder="contact@party.com"
            value={formData.email || ''}
            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            error={formErrors.email}
          />

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Party Group
            </label>
            <ModernSelect
              value={formData.party_group_id}
              onChange={(e) => setFormData({ ...formData, party_group_id: Number(e.target.value) })}
              className="w-full px-3 py-1.5 text-sm rounded-md bg-secondary border border-border focus:outline-none focus:ring-1 focus:ring-primary"
            >
              {groups.map((g) => (
                <option key={g.group_id} value={g.group_id}>
                  {g.group_name}
                </option>
              ))}
            </ModernSelect>
          </div>
        </div>

        {/* Address Section */}
        <div className="p-3 bg-secondary/30 rounded-lg border border-border space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-primary" />
              Addresses
            </span>
            <label className="flex items-center gap-2 cursor-pointer text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={sameAsBilling}
                onChange={(e) => setSameAsBilling(e.target.checked)}
                className="rounded border-border text-primary focus:ring-primary"
              />
              Shipping address same as billing
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-3">
              <Input
                label="Billing Address"
                placeholder="Shop/Building, Street, Area"
                value={formData.address || ''}
                onChange={(e) => handleAddressChange(e.target.value)}
              />
            </div>
            <div>
              <Input
                label="PIN Code"
                placeholder="6-digit PIN"
                value={formData.pincode || ''}
                onChange={(e) => handlePincodeChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
                error={formErrors.pincode}
              />
            </div>
          </div>

          {!sameAsBilling && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2 border-t border-border/50">
              <div className="md:col-span-3">
                <Input
                  label="Shipping / Delivery Address"
                  placeholder="Delivery location, Warehouse, etc."
                  value={formData.name_shipping_address || ''}
                  onChange={(e) => setFormData({ ...formData, name_shipping_address: e.target.value })}
                />
              </div>
              <div>
                <Input
                  label="Shipping PIN"
                  placeholder="6-digit PIN"
                  value={formData.name_shipping_pincode || ''}
                  onChange={(e) => setFormData({ ...formData, name_shipping_pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                  error={formErrors.name_shipping_pincode}
                />
              </div>
            </div>
          )}
        </div>

        {/* Financial & Balances Section (Only editable on create or adjustments) */}
        {!editingParty && (
          <div className="p-3 bg-secondary/30 rounded-lg border border-border">
            <span className="text-xs font-semibold text-foreground block mb-2">
              Opening Balance & Credit Limits
            </span>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Input
                label={`Opening Balance (${getActiveCurrencySymbol()})`}
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={formData.opening_balance || ''}
                onChange={(e) => setFormData({ ...formData, opening_balance: parseFloat(e.target.value) || 0 })}
              />

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Balance Type
                </label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, opening_balance_type: 'to_receive' })}
                    className={`py-1.5 text-xs font-medium rounded-md border text-center transition-colors ${
                      formData.opening_balance_type === 'to_receive'
                        ? 'bg-amber-500/10 border-amber-500 text-amber-500 font-semibold'
                        : 'bg-secondary border-border text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    To Receive
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, opening_balance_type: 'to_pay' })}
                    className={`py-1.5 text-xs font-medium rounded-md border text-center transition-colors ${
                      formData.opening_balance_type === 'to_pay'
                        ? 'bg-emerald-500/10 border-emerald-500 text-emerald-500 font-semibold'
                        : 'bg-secondary border-border text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    To Pay
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-muted-foreground">Credit Limit ({getActiveCurrencySymbol()})</label>
                  <label className="flex items-center gap-1 cursor-pointer text-[11px] text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={formData.credit_limit_enabled === 1}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          credit_limit_enabled: e.target.checked ? 1 : 0,
                        })
                      }
                      className="rounded border-border text-primary"
                    />
                    Enable
                  </label>
                </div>
                <Input
                  disabled={formData.credit_limit_enabled !== 1}
                  type="number"
                  placeholder="e.g. 50000"
                  value={formData.credit_limit || ''}
                  onChange={(e) => setFormData({ ...formData, credit_limit: parseFloat(e.target.value) || 0 })}
                />
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <Button variant="outline" type="button" onClick={closeModal}>
            Cancel
          </Button>
          <Button type="submit" disabled={isLoading} className="gap-1.5">
            {editingParty ? (
              <>
                <Check className="w-4 h-4" />
                Update Party
              </>
            ) : (
              <>
                <UserPlus className="w-4 h-4" />
                Save Party
              </>
            )}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
