import React, { useState } from 'react';
import { Modal } from '../../components/ui/modal';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { Database, FileCode } from 'lucide-react';
import { CompanyProfile, CompanyProfileSchema } from '../../types/company';
import { ModernSelect } from '../../components/common/ModernSelect';

const GST_STATE_CODES: Record<string, string> = {
  '01': '01-Jammu & Kashmir',
  '02': '02-Himachal Pradesh',
  '03': '03-Punjab',
  '04': '04-Chandigarh',
  '05': '05-Uttarakhand',
  '06': '06-Haryana',
  '07': '07-Delhi',
  '08': '08-Rajasthan',
  '09': '09-Uttar Pradesh',
  '10': '10-Bihar',
  '11': '11-Sikkim',
  '12': '12-Arunachal Pradesh',
  '13': '13-Nagaland',
  '14': '14-Manipur',
  '15': '15-Mizoram',
  '16': '16-Tripura',
  '17': '17-Meghalaya',
  '18': '18-Assam',
  '19': '19-West Bengal',
  '20': '20-Jharkhand',
  '21': '21-Odisha',
  '22': '22-Chhattisgarh',
  '23': '23-Madhya Pradesh',
  '24': '24-Gujarat',
  '27': '27-Maharashtra',
  '29': '29-Karnataka',
  '30': '30-Goa',
  '32': '32-Kerala',
  '33': '33-Tamil Nadu',
  '36': '36-Telangana',
  '37': '37-Andhra Pradesh',
  '38': '38-Ladakh',
};

export const CreateCompanyModal: React.FC = () => {
  const { isCreateModalOpen, setCreateModalOpen, createCompany, isLoading, error } =
    useCompanyStore();
  const { setCurrentRoute } = useUIStore();

  const handleOpenImporter = (route: 'utilities-import-vyapar' | 'utilities-import-tally') => {
    setCreateModalOpen(false);
    setCurrentRoute(route);
  };

  const [formData, setFormData] = useState<CompanyProfile>({
    firm_name: '',
    firm_gstin_number: '',
    firm_state: '29-Karnataka',
    firm_phone: '',
    firm_email: '',
    firm_address: '',
    firm_pincode: '',
    firm_invoice_prefix: 'INV',
    firm_invoice_number: 0,
    firm_tax_invoice_prefix: 'TAX',
    firm_business_type: 1,
    firm_business_category: '',
  });

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const handleGstinChange = (gstin: string) => {
    const cleanGstin = gstin.toUpperCase().trim();
    const prefix = cleanGstin.substring(0, 2);
    const detectedState = GST_STATE_CODES[prefix];

    setFormData((prev) => ({
      ...prev,
      firm_gstin_number: cleanGstin,
      firm_state: detectedState || prev.firm_state,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErrors({});

    const validation = CompanyProfileSchema.safeParse(formData);
    if (!validation.success) {
      const errMap: Record<string, string> = {};
      for (const err of validation.error.issues) {
        if (err.path[0]) {
          errMap[String(err.path[0])] = err.message;
        }
      }
      setFormErrors(errMap);
      return;
    }

    const success = await createCompany(formData);
    if (success) {
      setFormData({
        firm_name: '',
        firm_gstin_number: '',
        firm_state: '29-Karnataka',
        firm_phone: '',
        firm_email: '',
        firm_address: '',
        firm_pincode: '',
        firm_invoice_prefix: 'INV',
        firm_invoice_number: 0,
        firm_tax_invoice_prefix: 'TAX',
        firm_business_type: 1,
        firm_business_category: '',
      });
    }
  };

  return (
    <Modal
      isOpen={isCreateModalOpen}
      onClose={() => setCreateModalOpen(false)}
      title="Create New Company"
      description="Set up an independent, offline-first company database with automatic GST configuration."
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4 py-1">
        {error && (
          <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-xs text-destructive">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Business Name */}
          <div className="md:col-span-2">
            <Input
              label="Business Name *"
              placeholder="e.g. Apex Industrial Supplies"
              value={formData.firm_name}
              onChange={(e) => setFormData({ ...formData, firm_name: e.target.value })}
              error={formErrors.firm_name}
              autoFocus
            />
          </div>

          {/* GSTIN with Auto State Detection */}
          <div>
            <Input
              label="GSTIN (Optional)"
              placeholder="e.g. 29ABCDE1234F1Z5"
              value={formData.firm_gstin_number || ''}
              onChange={(e) => handleGstinChange(e.target.value)}
              error={formErrors.firm_gstin_number}
              helperText="State is auto-detected from first 2 digits"
            />
          </div>

          {/* State */}
          <div className="flex flex-col gap-1.5 w-full">
            <label className="text-xs font-medium text-foreground">Place of Supply / State *</label>
            <ModernSelect
              className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              value={formData.firm_state}
              onChange={(e) => setFormData({ ...formData, firm_state: e.target.value })}
            >
              {Object.entries(GST_STATE_CODES).map(([code, name]) => (
                <option key={code} value={name}>
                  {name}
                </option>
              ))}
            </ModernSelect>
          </div>

          {/* Phone */}
          <div>
            <Input
              label="Phone Number"
              placeholder="e.g. 9876543210"
              value={formData.firm_phone || ''}
              onChange={(e) => setFormData({ ...formData, firm_phone: e.target.value })}
            />
          </div>

          {/* Invoice Prefix */}
          <div>
            <Input
              label="Invoice Prefix"
              placeholder="INV"
              value={formData.firm_invoice_prefix || 'INV'}
              onChange={(e) => setFormData({ ...formData, firm_invoice_prefix: e.target.value })}
              helperText="Prefix for auto-incrementing bill numbers"
            />
          </div>

          {/* Business Type */}
          <div className="flex flex-col gap-1.5 w-full">
            <label className="text-xs font-medium text-foreground">Business Type</label>
            <ModernSelect
              className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              value={formData.firm_business_type}
              onChange={(e) => setFormData({ ...formData, firm_business_type: Number(e.target.value) })}
            >
              <option value={1}>Retailer / Shop</option>
              <option value={2}>Wholesaler / Distributor</option>
              <option value={3}>Service Provider</option>
              <option value={4}>Manufacturer</option>
            </ModernSelect>
          </div>

          {/* Email */}
          <div>
            <Input
              label="Billing Email"
              placeholder="e.g. accounts@apex.com"
              type="email"
              value={formData.firm_email || ''}
              onChange={(e) => setFormData({ ...formData, firm_email: e.target.value })}
              error={formErrors.firm_email}
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-border mt-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setCreateModalOpen(false)}
            disabled={isLoading}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isLoading} className="min-w-[120px]">
            {isLoading ? 'Creating...' : 'Create Company'}
          </Button>
        </div>

        {/* Quick Migration Shortcuts */}
        <div className="pt-3 border-t border-border/70 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-border/60" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Or migrate an existing business
            </span>
            <div className="h-px flex-1 bg-border/60" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleOpenImporter('utilities-import-vyapar')}
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-border bg-secondary/30 hover:bg-primary/10 hover:border-primary/40 text-left transition-colors"
            >
              <div className="h-8 w-8 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Database className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-foreground">Import from Vyapar</div>
                <div className="text-[10.5px] text-muted-foreground">.vyb / .vyp / .zip backup</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => handleOpenImporter('utilities-import-tally')}
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-border bg-secondary/30 hover:bg-primary/10 hover:border-primary/40 text-left transition-colors"
            >
              <div className="h-8 w-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <FileCode className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-foreground">Import from Tally</div>
                <div className="text-[10.5px] text-muted-foreground">TallyPrime XML masters</div>
              </div>
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
