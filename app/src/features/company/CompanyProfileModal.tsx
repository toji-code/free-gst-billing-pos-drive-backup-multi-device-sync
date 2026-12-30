import React, { useState, useEffect } from 'react';
import {
  Building2,
  X,
  Save,
  Upload,
  Phone,
  Mail,
  MapPin,
  ShieldCheck,
  CreditCard,
  Image as ImageIcon,
  Check,
  PenTool,
} from 'lucide-react';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { Button } from '../../components/ui/button';
import { CompanyProfile } from '../../types/company';
import { ModernSelect } from '../../components/common/ModernSelect';
import { GST_STATES, normalizeGstState, stateLabelFromGstin } from '../../utils/gst-states';

export const CompanyProfileModal: React.FC = () => {
  const { isCompanyProfileModalOpen, setCompanyProfileModalOpen } = useUIStore();
  const { activeCompany, fetchCompanies } = useCompanyStore();

  const [formData, setFormData] = useState<CompanyProfile>({
    firm_name: '',
    firm_gstin_number: '',
    firm_state: '29-Karnataka',
    firm_phone: '',
    firm_email: '',
    firm_address: '',
    firm_pincode: '',
    firm_invoice_prefix: 'INV',
    firm_invoice_number: 1,
    firm_tax_invoice_prefix: 'TAX',
    firm_bank_name: '',
    firm_bank_account_number: '',
    firm_bank_ifsc_code: '',
    firm_upi_bank_account_number: '',
    firm_business_type: 1,
    firm_business_category: 'Retail & Wholesale',
  });

  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [signaturePreview, setSignaturePreview] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isCompanyProfileModalOpen && window.api) {
      window.api.getCompanyProfile().then((res) => {
        if (res.success && res.profile) {
          setFormData((prev) => ({
            ...prev,
            ...res.profile,
            firm_name: res.profile?.firm_name || activeCompany?.name || '',
            firm_gstin_number: res.profile?.firm_gstin_number || activeCompany?.gstin || '',
            firm_state: normalizeGstState(
              res.profile?.firm_state || activeCompany?.state,
              res.profile?.firm_gstin_number || activeCompany?.gstin
            ) || '29-Karnataka',
            firm_phone: res.profile?.firm_phone || activeCompany?.phone || '',
          }));
        } else if (activeCompany) {
          setFormData((prev) => ({
            ...prev,
            firm_name: activeCompany.name,
            firm_gstin_number: activeCompany.gstin || '',
            firm_state: normalizeGstState(activeCompany.state, activeCompany.gstin) || '29-Karnataka',
            firm_phone: activeCompany.phone || '',
          }));
        }
      });
      // Load saved logo/signature from localStorage
      const savedLogo = localStorage.getItem(`company_logo_${activeCompany?.id || 'default'}`);
      if (savedLogo) setLogoPreview(savedLogo);
      const savedSig = localStorage.getItem(`company_sig_${activeCompany?.id || 'default'}`);
      if (savedSig) setSignaturePreview(savedSig);
    }
  }, [isCompanyProfileModalOpen, activeCompany]);

  if (!isCompanyProfileModalOpen) return null;

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const result = event.target?.result as string;
        setLogoPreview(result);
        void window.api?.setSetting?.('company_logo_data_url', result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSignatureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const result = event.target?.result as string;
        setSignaturePreview(result);
        void window.api?.setSetting?.('company_signature_data_url', result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      if (window.api) {
        const res = await window.api.updateCompanyProfile(formData);
        if (res.success) {
          setToastMsg('Company Profile Saved Successfully!');
          await fetchCompanies();
          setTimeout(() => {
            setToastMsg(null);
            setCompanyProfileModalOpen(false);
          }, 800);
        } else {
          setToastMsg(`Error: ${res.error}`);
        }
      }
    } catch (err: any) {
      setToastMsg(`Error: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCompanyProfileModalOpen(false);
      }}
    >
      <div className="w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-secondary/30">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center font-bold">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">Edit Business Profile</h2>
              <p className="text-xs text-muted-foreground">
                Update company details, GSTIN, branding logo, and authorized signature in database
              </p>
            </div>
          </div>
          <button
            onClick={() => setCompanyProfileModalOpen(false)}
            className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {toastMsg && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 rounded-lg font-semibold flex items-center gap-2">
              <Check className="w-4 h-4" />
              <span>{toastMsg}</span>
            </div>
          )}

          {/* Business Core Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-foreground block mb-1">
                Business Name <span className="text-destructive">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.firm_name}
                onChange={(e) => setFormData({ ...formData, firm_name: e.target.value })}
                placeholder="e.g. Acme Retail Pvt Ltd"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-foreground text-xs focus:border-primary outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-foreground block mb-1">GSTIN Number</label>
              <input
                type="text"
                maxLength={15}
                value={formData.firm_gstin_number || ''}
                onChange={(e) => {
                  const nextGstin = e.target.value.toUpperCase().trim();
                  const detectedState = stateLabelFromGstin(nextGstin);
                  setFormData((prev) => ({
                    ...prev,
                    firm_gstin_number: nextGstin,
                    firm_state: detectedState || prev.firm_state,
                  }));
                }}
                placeholder="e.g. 29ABCDE1234F1Z5"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-foreground text-xs font-mono uppercase focus:border-primary outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-foreground block mb-1">Phone Number</label>
              <input
                type="text"
                value={formData.firm_phone || ''}
                onChange={(e) => setFormData({ ...formData, firm_phone: e.target.value })}
                placeholder="e.g. 9876543210"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-foreground text-xs focus:border-primary outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-foreground block mb-1">Email Address</label>
              <input
                type="email"
                value={formData.firm_email || ''}
                onChange={(e) => setFormData({ ...formData, firm_email: e.target.value })}
                placeholder="e.g. billing@company.com"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-foreground text-xs focus:border-primary outline-none"
              />
            </div>
          </div>

          {/* Address & State */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="font-semibold text-foreground block mb-1">Billing Address</label>
              <input
                type="text"
                value={formData.firm_address || ''}
                onChange={(e) => setFormData({ ...formData, firm_address: e.target.value })}
                placeholder="Street address, city"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-foreground text-xs focus:border-primary outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-foreground block mb-1">Pincode</label>
              <input
                type="text"
                maxLength={6}
                value={formData.firm_pincode || ''}
                onChange={(e) => setFormData({ ...formData, firm_pincode: e.target.value })}
                placeholder="560001"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-foreground text-xs font-mono focus:border-primary outline-none"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-foreground block mb-1">State of Supply</label>
            <ModernSelect
              value={normalizeGstState(formData.firm_state, formData.firm_gstin_number) || '29-Karnataka'}
              onChange={(e) => setFormData({ ...formData, firm_state: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-border bg-background text-foreground text-xs focus:border-primary outline-none"
            >
              {GST_STATES.map((st) => (
                <option key={st.code} value={st.label}>
                  {st.label}
                </option>
              ))}
            </ModernSelect>
          </div>

          {/* Branding: Logo & Signature Uploads (Point 23) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-border">
            {/* Logo Upload */}
            <div className="p-3.5 border border-border rounded-xl bg-secondary/20 flex flex-col items-center justify-center text-center">
              <span className="font-semibold text-foreground mb-2 flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-primary" />
                <span>Company Logo</span>
              </span>
              {logoPreview ? (
                <div className="relative mb-2">
                  <img
                    src={logoPreview}
                    alt="Logo"
                    className="h-16 w-32 object-contain rounded border border-border bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setLogoPreview(null);
                      localStorage.removeItem(`company_logo_${activeCompany?.id || 'default'}`);
                    }}
                    className="absolute -top-1.5 -right-1.5 p-0.5 bg-rose-600 text-white rounded-full"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <div className="w-24 h-14 border border-dashed border-border rounded flex items-center justify-center text-muted-foreground mb-2">
                  <ImageIcon className="w-6 h-6 opacity-40" />
                </div>
              )}
              <label className="cursor-pointer px-3 py-1 bg-card hover:bg-secondary border border-border rounded-lg text-[11px] font-semibold text-foreground transition-colors">
                <Upload className="w-3 h-3 inline mr-1" />
                <span>Upload Logo</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
              </label>
            </div>

            {/* Signature Upload */}
            <div className="p-3.5 border border-border rounded-xl bg-secondary/20 flex flex-col items-center justify-center text-center">
              <span className="font-semibold text-foreground mb-2 flex items-center gap-1.5">
                <PenTool className="w-4 h-4 text-emerald-600" />
                <span>Authorized Signature</span>
              </span>
              {signaturePreview ? (
                <div className="relative mb-2">
                  <img
                    src={signaturePreview}
                    alt="Signature"
                    className="h-16 w-32 object-contain rounded border border-border bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSignaturePreview(null);
                      localStorage.removeItem(`company_sig_${activeCompany?.id || 'default'}`);
                    }}
                    className="absolute -top-1.5 -right-1.5 p-0.5 bg-rose-600 text-white rounded-full"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <div className="w-24 h-14 border border-dashed border-border rounded flex items-center justify-center text-muted-foreground mb-2">
                  <PenTool className="w-6 h-6 opacity-40" />
                </div>
              )}
              <label className="cursor-pointer px-3 py-1 bg-card hover:bg-secondary border border-border rounded-lg text-[11px] font-semibold text-foreground transition-colors">
                <Upload className="w-3 h-3 inline mr-1" />
                <span>Upload Signature</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleSignatureUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCompanyProfileModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSaving} className="gap-1.5">
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Saving...' : 'Save Profile'}</span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
