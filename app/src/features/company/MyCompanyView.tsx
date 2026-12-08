import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Image as ImageIcon,
  Lock,
  MapPin,
  PenTool,
  Phone,
  Plus,
  QrCode,
  Save,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { useAuthStore } from '../../store/auth.store';
import { usePrintStore } from '../../store/print.store';
import { useBankingStore } from '../../store/banking.store';
import { useQrLightboxStore } from '../../store/qr-lightbox.store';
import { InteractiveQrCode } from '../../components/shared/InteractiveQrCode';
import { CloudCredentialsModal } from '../sync-backup/CloudCredentialsModal';
import { AddEditStaffUserModal } from '../sync-backup/AddEditStaffUserModal';
import { CompanyAnalyticsEngine } from './CompanyAnalyticsEngine';
import { AccountSecurityTab } from './AccountSecurityTab';
import { CompanySocialHub } from './CompanySocialHub';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { CompanyProfile } from '../../types/company';
import { User } from '../../types/user';
import { SyncMode, SyncStatusSnapshot } from '../../types/sync';
import { generateQrDataUrl, generateUpiUrl } from '../../utils/upi-qr';
import { cleanSignatureImage } from '../../utils/image-clean';
import { evaluateUserSwitchPermission, normalizeRole } from '../../utils/role-permissions';
import { ModernSelect } from '../../components/common/ModernSelect';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import {
  getInitialRouteSnapshot,
  useEscapeKeyDismiss,
  useOverlayFocusRestore,
  useRouteNavigationState,
} from '../../hooks/useRouteNavigationState';
import { CompanyHubAnalyticsPeriod } from '../../types/company-hub';

type CompanyTab = 'profile' | 'health' | 'security' | 'social';
type LogoShape = 'square' | 'circle' | 'banner';

interface CustomMetadataField {
  id: string;
  label: string;
  value: string;
  visible: boolean;
}

const DEFAULT_CUSTOM_FIELDS: CustomMetadataField[] = [
  { id: 'msme', label: 'MSME / Udyam No', value: '', visible: true },
  { id: 'license', label: 'FSSAI / Trade License', value: '', visible: true },
  { id: 'iso', label: 'IEC / ISO Reg No', value: '', visible: false },
];

const BUSINESS_TYPES: Record<number, string> = {
  1: 'Retail',
  2: 'Wholesale',
  3: 'Service',
  4: 'Manufacturing',
};

const INDIAN_STATES = [
  '29-Karnataka',
  '27-Maharashtra',
  '33-Tamil Nadu',
  '07-Delhi',
  '24-Gujarat',
  '36-Telangana',
  '37-Andhra Pradesh',
  '32-Kerala',
  '19-West Bengal',
  '08-Rajasthan',
  '09-Uttar Pradesh',
  '06-Haryana',
  '03-Punjab',
  '21-Odisha',
  '10-Bihar',
  '23-Madhya Pradesh',
  '18-Assam',
];

export const MyCompanyView: React.FC = () => {
  const {
    companyHubTargetTab,
    setCompanyHubTargetTab,
    setCurrentSubTab,
    pendingScrollRestore,
    setCurrentRoute,
    goBack,
  } = useUIStore();
  const openQrLightbox = useQrLightboxStore((s) => s.openQrLightbox);
  const {
    companies,
    activeCompany,
    fetchCompanies,
    switchCompany,
    setCreateModalOpen,
  } = useCompanyStore();
  const {
    currentUser,
    securityStatus,
    setCurrentUser,
    loadUsers: reloadAuthUsers,
    switchUser,
    setUserPin,
  } = useAuthStore();
  const {
    config: printConfig,
    loadConfig: loadPrintConfig,
    updateConfig: updatePrintConfig,
    setBusinessUpi,
  } = usePrintStore();
  const {
    accounts: bankAccounts,
    upiIds: businessUpiIds,
    loadAccounts: loadBankAccounts,
    loadUpiIds,
  } = useBankingStore();

  const isOwner = normalizeRole(currentUser?.role) === 'OWNER';
  const canManageSignature = isOwner || !securityStatus?.multiUserStaffEnabled;

  const [activeTab, setActiveTab] = useState<CompanyTab>(() => {
    if (companyHubTargetTab) return companyHubTargetTab;
    const state = useUIStore.getState();
    const restoredSub =
      state.pendingScrollRestore?.route === 'my-company'
        ? state.pendingScrollRestore.subTab
        : state.routeHistory[state.routeHistory.length - 1]?.route === 'my-company'
          ? state.routeHistory[state.routeHistory.length - 1]?.subTab
          : undefined;
    if (
      restoredSub === 'profile' ||
      restoredSub === 'health' ||
      restoredSub === 'security' ||
      restoredSub === 'social'
    ) {
      return restoredSub;
    }
    return 'profile';
  });

  useEffect(() => {
    if (companyHubTargetTab) {
      setActiveTab(companyHubTargetTab);
      setCompanyHubTargetTab(null);
    }
  }, [companyHubTargetTab, setCompanyHubTargetTab]);

  useEffect(() => {
    if (
      pendingScrollRestore?.route === 'my-company' &&
      (pendingScrollRestore.subTab === 'profile' ||
        pendingScrollRestore.subTab === 'health' ||
        pendingScrollRestore.subTab === 'security' ||
        pendingScrollRestore.subTab === 'social')
    ) {
      setActiveTab(pendingScrollRestore.subTab);
    }
  }, [pendingScrollRestore]);

  useEffect(() => {
    setCurrentSubTab(activeTab);
  }, [activeTab, setCurrentSubTab]);
  const initialSnap = React.useMemo(() => getInitialRouteSnapshot('my-company'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;

  const [isEditMode, setIsEditMode] = useState<boolean>(() => Boolean(initialSnapFilters?.isEditMode));
  const [healthPeriod, setHealthPeriod] = useState<CompanyHubAnalyticsPeriod>(
    () => (initialSnapFilters?.healthPeriod as CompanyHubAnalyticsPeriod) || 'this_fy'
  );
  const [healthStart, setHealthStart] = useState<string>(() => {
    if (typeof initialSnapFilters?.healthStart === 'string') return initialSnapFilters.healthStart;
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [healthEnd, setHealthEnd] = useState<string>(() =>
    typeof initialSnapFilters?.healthEnd === 'string'
      ? initialSnapFilters.healthEnd
      : new Date().toISOString().slice(0, 10)
  );
  const [healthShowTableCounts, setHealthShowTableCounts] = useState<boolean>(() =>
    Boolean(initialSnapFilters?.healthShowTableCounts)
  );

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'my-company',
    subTab: activeTab,
    filters: {
      isEditMode,
      healthPeriod,
      healthStart,
      healthEnd,
      healthShowTableCounts,
    },
    onRestore: (snap) => {
      if (
        snap.subTab === 'profile' ||
        snap.subTab === 'health' ||
        snap.subTab === 'security' ||
        snap.subTab === 'social'
      ) {
        setActiveTab(snap.subTab);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.isEditMode === 'boolean') setIsEditMode(f.isEditMode);
      if (typeof f.healthPeriod === 'string') setHealthPeriod(f.healthPeriod as CompanyHubAnalyticsPeriod);
      if (typeof f.healthStart === 'string') setHealthStart(f.healthStart);
      if (typeof f.healthEnd === 'string') setHealthEnd(f.healthEnd);
      if (typeof f.healthShowTableCounts === 'boolean') setHealthShowTableCounts(f.healthShowTableCounts);
    },
  });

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
    extended: {
      legal_name: '',
      pan_number: '',
      secondary_phone: '',
      website: '',
      city: '',
      logo_data_url: '',
      signature_data_url: '',
    },
  });

  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoShape, setLogoShape] = useState<LogoShape>('square');
  const [logoLightboxOpen, setLogoLightboxOpen] = useState(false);
  const [signaturePreview, setSignaturePreview] = useState<string | null>(null);
  const [signatureLightboxOpen, setSignatureLightboxOpen] = useState(false);
  const [autoCleanSig, setAutoCleanSig] = useState(true);
  const [cleaningSig, setCleaningSig] = useState(false);
  const [upiQrDataUrl, setUpiQrDataUrl] = useState<string>('');
  const [showUpiOnInvoices, setShowUpiOnInvoices] = useState<boolean>(true);
  const [customFields, setCustomFields] = useState<CustomMetadataField[]>(DEFAULT_CUSTOM_FIELDS);
  const [editingCustomFields, setEditingCustomFields] = useState(false);
  const [switchCompanyModalOpen, setSwitchCompanyModalOpen] = useState(false);
  const [showFullAccountNo, setShowFullAccountNo] = useState(false);
  const [copiedGstin, setCopiedGstin] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  // Tab 3: Google, Sync, RBAC
  const [googleStatus, setGoogleStatus] = useState<any>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);

  const [users, setUsers] = useState<User[]>([]);
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [editingStaffUser, setEditingStaffUser] = useState<User | null>(null);
  const [switchPinPromptUser, setSwitchPinPromptUser] = useState<User | null>(null);
  const [switchSecretInput, setSwitchSecretInput] = useState('');
  const [switchBusy, setSwitchBusy] = useState(false);

  const [isCredModalOpen, setIsCredModalOpen] = useState(false);

  useOverlayFocusRestore(
    Boolean(
      staffModalOpen ||
        switchPinPromptUser ||
        isCredModalOpen ||
        switchCompanyModalOpen ||
        logoLightboxOpen ||
        signatureLightboxOpen
    ),
    captureForOverlay,
    restoreAfterOverlay
  );
  useEscapeKeyDismiss(Boolean(switchPinPromptUser), () => setSwitchPinPromptUser(null));
  useEscapeKeyDismiss(logoLightboxOpen, () => setLogoLightboxOpen(false));
  useEscapeKeyDismiss(signatureLightboxOpen, () => setSignatureLightboxOpen(false));
  useEscapeKeyDismiss(switchCompanyModalOpen, () => setSwitchCompanyModalOpen(false));

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      if (e.defaultPrevented) return;
      if (
        staffModalOpen ||
        switchPinPromptUser ||
        isCredModalOpen ||
        switchCompanyModalOpen ||
        logoLightboxOpen ||
        signatureLightboxOpen ||
        useQrLightboxStore.getState().target !== null
      ) {
        return;
      }
      const ui = useUIStore.getState();
      if (ui.isSearchOpen || ui.isCompanyProfileModalOpen || ui.globalEditorTarget) return;
      if (document.querySelector('[role="dialog"]')) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (isEditMode) {
        e.preventDefault();
        e.stopPropagation();
        setIsEditMode(false);
        return;
      }
      if (ui.routeHistory.length > 1) {
        e.preventDefault();
        e.stopPropagation();
        goBack('dashboard');
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [
    goBack,
    isCredModalOpen,
    isEditMode,
    logoLightboxOpen,
    signatureLightboxOpen,
    staffModalOpen,
    switchCompanyModalOpen,
    switchPinPromptUser,
  ]);

  const notify = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 3800);
  }, []);

  const loadCompanyProfile = useCallback(async () => {
    if (!window.api) return;
    try {
      const res = await window.api.getCompanyProfile();
      if (res.success && res.profile) {
        const p = res.profile;
        const ext = p.extended || {};
        const compKey = activeCompany?.id || 'default';
        const lsLogo =
          ext.logo_data_url !== undefined
            ? ext.logo_data_url || ''
            : localStorage.getItem(`company_logo_${compKey}`) || '';
        const lsSig =
          ext.signature_data_url !== undefined
            ? ext.signature_data_url || ''
            : localStorage.getItem(`company_signature_${compKey}`) ||
              localStorage.getItem(`company_sig_${compKey}`) ||
              '';
        const derivedPan =
          ext.pan_number ||
          (p.firm_gstin_number && p.firm_gstin_number.length >= 12
            ? p.firm_gstin_number.slice(2, 12)
            : '');

        setFormData({
          firm_id: p.firm_id,
          firm_name: p.firm_name || activeCompany?.name || '',
          firm_gstin_number: p.firm_gstin_number || activeCompany?.gstin || '',
          firm_state: p.firm_state || activeCompany?.state || '29-Karnataka',
          firm_phone: p.firm_phone || activeCompany?.phone || '',
          firm_email: p.firm_email || '',
          firm_address: p.firm_address || '',
          firm_pincode: p.firm_pincode || '',
          firm_invoice_prefix: p.firm_invoice_prefix || 'INV',
          firm_invoice_number: p.firm_invoice_number ?? 1,
          firm_tax_invoice_prefix: p.firm_tax_invoice_prefix || 'TAX',
          firm_bank_name: p.firm_bank_name || '',
          firm_bank_account_number: p.firm_bank_account_number || '',
          firm_bank_ifsc_code: p.firm_bank_ifsc_code || '',
          firm_upi_bank_account_number: p.firm_upi_bank_account_number || printConfig.upiId || '',
          firm_business_type: p.firm_business_type ?? 1,
          firm_business_category: p.firm_business_category || 'Retail & Wholesale',
          extended: {
            legal_name: ext.legal_name || '',
            pan_number: derivedPan,
            secondary_phone: ext.secondary_phone || p.firm_phone_secondary || '',
            website: ext.website || '',
            city: ext.city || '',
            logo_data_url: lsLogo,
            signature_data_url: lsSig,
          },
        });
        setLogoPreview(lsLogo || null);
        setSignaturePreview(lsSig || null);
      } else if (activeCompany) {
        setFormData((prev) => ({
          ...prev,
          firm_name: activeCompany.name,
          firm_gstin_number: activeCompany.gstin || '',
          firm_state: activeCompany.state,
          firm_phone: activeCompany.phone || '',
        }));
      }
    } catch (err) {
      console.error('[MyCompanyView] loadCompanyProfile error:', err);
    }
  }, [activeCompany, printConfig.upiId]);

  const loadAccountAndSyncState = useCallback(async () => {
    if (!window.api) return;
    try {
      const [gRes, sRes, uRes, cfgMap] = await Promise.all([
        window.api.getGoogleCloudStatus?.(),
        window.api.getSyncStatus?.(),
        window.api.listUsers?.(true),
        window.api.getAllSettings?.(),
      ]);
      if (gRes) setGoogleStatus(gRes);
      if (sRes?.success && sRes.status) setSyncStatus(sRes.status);
      if (uRes?.success && uRes.users) setUsers(uRes.users);
      if (cfgMap) {
        const shape = String(cfgMap['company_logo_shape'] || 'square');
        if (shape === 'square' || shape === 'circle' || shape === 'banner') {
          setLogoShape(shape);
        }
        setShowUpiOnInvoices(cfgMap['print_show_upi_qr'] !== '0');
        const rawCf = cfgMap['company_custom_fields_json'];
        if (rawCf) {
          try {
            const parsed = JSON.parse(rawCf);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setCustomFields(parsed.slice(0, 3));
            }
          } catch {
            // keep default custom fields
          }
        }
      }
    } catch (err) {
      console.error('[MyCompanyView] account/sync load error:', err);
    }
  }, []);

  useEffect(() => {
    void loadPrintConfig();
    void loadBankAccounts();
    void loadUpiIds();
    void loadCompanyProfile();
    void loadAccountAndSyncState();
    const onGoogleChanged = () => {
      void loadAccountAndSyncState();
    };
    window.addEventListener('bgs:google-auth-changed', onGoogleChanged);
    return () => {
      window.removeEventListener('bgs:google-auth-changed', onGoogleChanged);
    };
  }, [loadPrintConfig, loadBankAccounts, loadUpiIds, loadCompanyProfile, loadAccountAndSyncState]);

  const linkedBankLedgers = bankAccounts.filter(
    (b) => b.account_id !== 1 && Number(b.account_type) !== 2 && b.account_type !== 'CASH' && b.is_active !== 0
  );
  const defaultLedgerBank =
    linkedBankLedgers.find((b) => b.is_default === 1) || linkedBankLedgers[0] || null;
  const primaryLedgerUpi =
    (businessUpiIds || []).find((u: any) => u.is_default === 1) || (businessUpiIds || [])[0] || null;

  const displayedBankName = formData.firm_bank_name || defaultLedgerBank?.bank_name || defaultLedgerBank?.account_name || '';
  const displayedBankAccNo = formData.firm_bank_account_number || defaultLedgerBank?.account_number || '';
  const displayedBankIfsc = formData.firm_bank_ifsc_code || defaultLedgerBank?.ifsc_code || '';

  const effectiveUpiId = (
    formData.firm_upi_bank_account_number ||
    printConfig.upiId ||
    primaryLedgerUpi?.upi_id ||
    defaultLedgerBank?.upi_id ||
    ''
  ).trim();

  const handleSetPrimaryInvoiceBank = async (bank: typeof defaultLedgerBank) => {
    if (!bank || !window.api) return;
    setIsSaving(true);
    try {
      const targetUpi = bank.upi_id || effectiveUpiId || '';
      const updatedProfile: CompanyProfile = {
        ...formData,
        firm_bank_name: bank.bank_name || bank.account_name || '',
        firm_bank_account_number: bank.account_number || '',
        firm_bank_ifsc_code: bank.ifsc_code || '',
        firm_upi_bank_account_number: targetUpi,
      };
      const [bankRes, profRes] = await Promise.all([
        window.api.updateBankAccount?.(bank.account_id, { is_default: true }).catch(() => null),
        window.api.updateCompanyProfile?.(updatedProfile),
      ]);
      if (targetUpi) {
        await setBusinessUpi(targetUpi, updatedProfile.firm_name || activeCompany?.name);
      }
      if (profRes?.success || bankRes) {
        setFormData(updatedProfile);
        await loadBankAccounts();
        await loadCompanyProfile();
        notify(`Set "${bank.account_name}" as Primary Invoice Bank!`);
      } else {
        notify('Could not update primary bank account.', true);
      }
    } catch (err: any) {
      notify(err?.message || 'Error linking bank account', true);
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    if (!effectiveUpiId) {
      setUpiQrDataUrl('');
      return;
    }
    const url = generateUpiUrl({
      upiId: effectiveUpiId,
      payeeName: formData.firm_name || activeCompany?.name || 'Business',
      transactionNote: 'Invoice Payment',
    });
    void generateQrDataUrl(url, { width: 160 }).then((qr) => setUpiQrDataUrl(qr));
  }, [effectiveUpiId, formData.firm_name, activeCompany?.name]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const result = reader.result as string;
      setLogoPreview(result);
      const updatedForm: CompanyProfile = {
        ...formData,
        extended: { ...(formData.extended || {}), logo_data_url: result },
      };
      setFormData(updatedForm);
      localStorage.setItem(`company_logo_${activeCompany?.id || 'default'}`, result);
      void updatePrintConfig({ logoDataUrl: result });
      try {
        await window.api?.updateCompanyProfile?.(updatedForm);
        await fetchCompanies();
        notify('Company logo updated across header, sidebar, and print templates!');
      } catch {
        notify('Logo preview updated locally — click Save Profile to finish.', true);
      }
    };
    reader.readAsDataURL(file);
  };

  const persistSignatureValue = async (nextSig: string, showOnDocs?: boolean) => {
    const compKey = activeCompany?.id || 'default';
    setSignaturePreview(nextSig || null);
    const updatedForm: CompanyProfile = {
      ...formData,
      extended: { ...(formData.extended || {}), signature_data_url: nextSig },
    };
    setFormData(updatedForm);
    if (nextSig) {
      localStorage.setItem(`company_sig_${compKey}`, nextSig);
      localStorage.setItem(`company_signature_${compKey}`, nextSig);
    } else {
      localStorage.removeItem(`company_sig_${compKey}`);
      localStorage.removeItem(`company_signature_${compKey}`);
    }
    try {
      await window.api?.updateCompanyProfile?.(updatedForm);
      await updatePrintConfig({
        signatureDataUrl: nextSig,
        ...(showOnDocs !== undefined ? { showSignature: showOnDocs } : {}),
      });
    } catch {
      notify('Could not persist signature change cleanly.', true);
    }
  };

  const handleSignatureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canManageSignature) {
      notify('Only the Owner can change the Authorized Signature when Multi-User PIN is enabled.', true);
      return;
    }
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const raw = reader.result as string;
      setCleaningSig(true);
      try {
        const finalSig = autoCleanSig ? await cleanSignatureImage(raw) : raw;
        await persistSignatureValue(finalSig, true);
        notify(
          autoCleanSig
            ? 'Signature cleaned (transparent ink) & synced across all bills!'
            : 'Authorized Signature updated & synced across all bills!'
        );
      } finally {
        setCleaningSig(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCleanExistingSignature = async () => {
    if (!canManageSignature || !signaturePreview) return;
    setCleaningSig(true);
    try {
      const cleaned = await cleanSignatureImage(signaturePreview);
      await persistSignatureValue(cleaned, true);
      notify('Paper background removed — transparent signature saved!');
    } finally {
      setCleaningSig(false);
    }
  };

  const handleRemoveSignature = async () => {
    if (!canManageSignature) {
      notify('Only the Owner can remove the Authorized Signature when Multi-User PIN is enabled.', true);
      return;
    }
    await persistSignatureValue('');
    notify('Authorized Signature removed across company profile and print templates.');
  };

  const handleDownloadSignaturePng = () => {
    if (!signaturePreview) return;
    const a = document.createElement('a');
    a.href = signaturePreview;
    a.download = `${(formData.firm_name || 'company').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-signature.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const finalLogo = logoPreview || formData.extended?.logo_data_url || '';
      const finalSig = signaturePreview || formData.extended?.signature_data_url || '';
      const payload: CompanyProfile = {
        ...formData,
        extended: {
          ...(formData.extended || {}),
          logo_data_url: finalLogo,
          signature_data_url: finalSig,
        },
      };
      const res = await window.api?.updateCompanyProfile?.(payload);
      if (res?.success) {
        await updatePrintConfig({
          logoDataUrl: finalLogo || undefined,
          signatureDataUrl: finalSig,
          ...(finalSig ? { showSignature: true } : {}),
        });
        if (payload.firm_upi_bank_account_number !== undefined) {
          await setBusinessUpi(
            payload.firm_upi_bank_account_number || '',
            payload.firm_name
          );
        }
        await fetchCompanies();
        await loadCompanyProfile();
        setIsEditMode(false);
        notify('Company profile & branding updated in SQLite!');
      } else {
        notify(res?.error || 'Failed to save company profile', true);
      }
    } catch (err: any) {
      notify(err?.message || 'Error saving company profile', true);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyGstin = () => {
    if (!formData.firm_gstin_number) return;
    navigator.clipboard?.writeText(formData.firm_gstin_number);
    setCopiedGstin(true);
    setTimeout(() => setCopiedGstin(false), 1800);
  };

  // Tab 3 Handlers: Google, Sync Mode, RBAC Switch/Delete, 2FA, PIN
  const handleGoogleConnectOrSwitch = async (switchFirst = false) => {
    setGoogleBusy(true);
    try {
      if (switchFirst) {
        await window.api?.logoutGoogle?.();
      }
      const res = await window.api?.connectGoogleOAuth?.();
      if (res?.success) {
        notify(`Connected Google account: ${res.user?.email || res.user?.name || 'Authorized'}`);
        window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
      } else {
        notify(res?.error || 'Google sign-in did not complete', true);
      }
      await loadAccountAndSyncState();
    } catch (err: any) {
      notify(err?.message || 'Google OAuth error', true);
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleGoogleBackupNow = async () => {
    setGoogleBusy(true);
    try {
      const res = await window.api?.createGoogleCloudBackup?.();
      if (res?.success) {
        notify('Encrypted SQLite backup uploaded to Google Drive!');
        await loadAccountAndSyncState();
      } else {
        notify(res?.error || 'Drive backup failed', true);
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setGoogleBusy(true);
    try {
      await window.api?.logoutGoogle?.();
      notify('Signed out of Google Cloud account.');
      window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
      await loadAccountAndSyncState();
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleChangeSyncMode = async (mode: SyncMode) => {
    setSyncBusy(true);
    try {
      const res = await window.api?.updateSyncConfig?.({ syncMode: mode });
      if (res?.success && res.status) {
        setSyncStatus(res.status);
        notify(`Multi-PC Sync mode switched to ${mode}`);
      } else {
        notify(res?.error || 'Could not update sync mode', true);
      }
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSwitchOperator = async (user: User, secretOrPin?: string) => {
    const actorRole = normalizeRole(currentUser?.role);
    const targetHasSecret = Boolean(user.require_password || user.has_pin || user.has_password);
    const perm = evaluateUserSwitchPermission(actorRole, user.role, targetHasSecret);
    if (!perm.allowed) {
      notify(perm.reason || 'Role switch not permitted for your account.', true);
      return;
    }
    if (perm.needsTargetSecret && !secretOrPin && !switchPinPromptUser) {
      setSwitchPinPromptUser(user);
      return;
    }
    setSwitchBusy(true);
    try {
      const ok = await switchUser(user, secretOrPin);
      if (ok) {
        setSwitchPinPromptUser(null);
        setSwitchSecretInput('');
        notify(`Active operator switched to ${user.username} (${user.role})`);
      } else if (perm.needsTargetSecret && !switchPinPromptUser) {
        setSwitchPinPromptUser(user);
      } else {
        notify('Invalid PIN or password for selected operator.', true);
      }
    } finally {
      setSwitchBusy(false);
    }
  };

  const handleSaveLogoShape = async (shape: LogoShape) => {
    setLogoShape(shape);
    try {
      await window.api?.setSetting?.('company_logo_shape', shape);
      notify(`Logo display shape updated to ${shape === 'banner' ? 'Full Banner' : shape === 'circle' ? 'Circle' : 'Rounded Square'}.`);
    } catch {
      // local fallback already applied
    }
  };

  const handleRemoveLogo = async () => {
    setLogoPreview(null);
    const updatedForm: CompanyProfile = {
      ...formData,
      extended: { ...(formData.extended || {}), logo_data_url: '' },
    };
    setFormData(updatedForm);
    localStorage.removeItem(`company_logo_${activeCompany?.id || 'default'}`);
    void updatePrintConfig({ logoDataUrl: undefined });
    try {
      await window.api?.updateCompanyProfile?.(updatedForm);
      await fetchCompanies();
      notify('Company logo removed across workspace and print templates.');
    } catch {
      notify('Could not persist logo removal.', true);
    }
  };

  const handleDownloadLogoPng = () => {
    if (!logoPreview) return;
    const a = document.createElement('a');
    a.href = logoPreview;
    a.download = `${(formData.firm_name || 'company').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-logo.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleSaveCustomFields = async () => {
    try {
      await window.api?.setSetting?.('company_custom_fields_json', JSON.stringify(customFields));
      setEditingCustomFields(false);
      notify('Custom business metadata fields saved!');
    } catch {
      notify('Failed to save custom metadata fields.', true);
    }
  };

  const handleToggleShowUpiOnInvoice = async (checked: boolean) => {
    setShowUpiOnInvoices(checked);
    try {
      await window.api?.setSetting?.('print_show_upi_qr', checked ? '1' : '0');
      notify(checked ? 'UPI QR enabled on Invoices & Thermal receipts!' : 'UPI QR hidden on printed invoices.');
    } catch {
      // ignore
    }
  };

  const handleExportBusinessCardPng = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 960, 540);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(1, '#1e293b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 960, 540);

    ctx.fillStyle = '#3b82f6';
    ctx.fillRect(0, 0, 960, 10);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 38px sans-serif';
    ctx.fillText(formData.firm_name || activeCompany?.name || 'My Business', 56, 100);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 20px sans-serif';
    ctx.fillText(
      `${BUSINESS_TYPES[formData.firm_business_type ?? 1] || 'Business'} ${formData.firm_business_category ? `• ${formData.firm_business_category}` : ''}`,
      56,
      140
    );

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 20px monospace';
    if (formData.firm_gstin_number) {
      ctx.fillText(`GSTIN: ${formData.firm_gstin_number}`, 56, 196);
    }

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '500 22px sans-serif';
    if (formData.firm_phone) ctx.fillText(`Phone: ${formData.firm_phone}`, 56, 268);
    if (formData.firm_email) ctx.fillText(`Email: ${formData.firm_email}`, 56, 308);
    if (formData.extended?.website) ctx.fillText(`Web: ${formData.extended.website}`, 56, 348);
    if (effectiveUpiId) ctx.fillText(`UPI Pay: ${effectiveUpiId}`, 56, 388);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '18px sans-serif';
    const addr = (formData.firm_address || formData.firm_state || '').replace(/\n/g, ', ').slice(0, 75);
    if (addr) ctx.fillText(addr, 56, 465);

    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(formData.firm_name || 'business').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-card.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    notify('Digital Business Card PNG downloaded!');
  };

  const maskedAccount = (acc?: string) => {
    const raw = (acc || '').trim();
    if (!raw) return 'Not configured';
    if (showFullAccountNo || raw.length <= 4) return raw;
    return `${'•'.repeat(Math.max(4, raw.length - 4))}${raw.slice(-4)}`;
  };

  const companyDisplayName = formData.firm_name || activeCompany?.name || 'My Business';
  const companyInitials = companyDisplayName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  const vCardPayload = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `ORG:${companyDisplayName}`,
    `FN:${companyDisplayName}`,
    formData.firm_phone ? `TEL;TYPE=WORK,VOICE:${formData.firm_phone}` : '',
    formData.firm_email ? `EMAIL:${formData.firm_email}` : '',
    formData.extended?.website ? `URL:${formData.extended.website}` : '',
    formData.firm_address ? `ADR:;;${formData.firm_address.replace(/\n/g, ' ')};${formData.extended?.city || ''};${formData.firm_state || ''};${formData.firm_pincode || ''};India` : '',
    'END:VCARD',
  ]
    .filter(Boolean)
    .join('\n');

  const logoShapeClass =
    logoShape === 'circle'
      ? 'w-14 h-14 rounded-full'
      : logoShape === 'banner'
        ? 'w-20 h-12 rounded-xl'
        : 'w-14 h-14 rounded-xl';

  return (
    <div className="space-y-4 text-foreground select-none">
      {/* Unified Standard Page Header */}
      <StandardPageHeader
        icon={
          <button
            type="button"
            onClick={() => setLogoLightboxOpen(true)}
            title="Click to preview, resize, replace or download Company Logo"
            className="w-full h-full flex items-center justify-center cursor-pointer"
          >
            {logoPreview ? (
              <img
                src={logoPreview}
                alt={companyDisplayName}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-sm font-black text-primary">
                {companyInitials || 'BG'}
              </span>
            )}
          </button>
        }
        iconClassName="bg-slate-50/90 dark:bg-secondary/40 border border-slate-200/90 dark:border-border overflow-hidden hover:ring-2 hover:ring-primary/40 transition-all"
        title={companyDisplayName}
        badge={
          <div className="flex flex-wrap items-center gap-2">
            {formData.firm_gstin_number ? (
              <button
                type="button"
                onClick={handleCopyGstin}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[11px] font-mono font-semibold hover:bg-emerald-500/15 transition-colors"
                title="Copy GSTIN"
              >
                <span>GSTIN: {formData.firm_gstin_number}</span>
                {copiedGstin ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              </button>
            ) : (
              <Badge
                variant="outline"
                className="text-[11px] font-medium bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25 px-2 py-0.5"
              >
                Unregistered / Composition
              </Badge>
            )}
            <Badge
              variant="outline"
              className="text-[11px] font-mono font-semibold bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25 px-2 py-0.5"
            >
              {activeCompany?.fiscalYearLabel || 'FY 2026-27'}
            </Badge>
          </div>
        }
        subtitle={[
          BUSINESS_TYPES[formData.firm_business_type ?? 1] || 'Retail',
          formData.firm_business_category || 'General Trade',
          formData.firm_state,
        ]
          .filter(Boolean)
          .join(' • ')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setActiveTab('profile');
                setIsEditMode(true);
              }}
              className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-semibold gap-1.5 shadow-xs"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Business Profile</span>
            </Button>
            {isOwner && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setSwitchCompanyModalOpen(true)}
                className="h-9 px-3.5 rounded-lg text-[13px] font-semibold gap-1.5"
              >
                <ArrowRightLeft className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Switch Company</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleExportBusinessCardPng}
              className="h-9 px-3.5 rounded-lg text-[13px] font-semibold gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Export Card</span>
            </Button>
          </div>
        }
      />

      {/* Modern Segmented Navigation Bar */}
      <nav className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 w-full bg-slate-100/90 dark:bg-secondary/60 p-1 rounded-xl border border-slate-200/80 dark:border-border shadow-2xs">
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className={`h-9 px-3.5 rounded-lg text-[13px] inline-flex items-center justify-center gap-2 whitespace-nowrap transition-all ${
            activeTab === 'profile'
              ? 'bg-white dark:bg-card text-blue-600 dark:text-blue-400 font-semibold shadow-xs ring-1 ring-slate-200/80 dark:ring-border'
              : 'text-slate-600 dark:text-muted-foreground font-medium hover:text-slate-900 dark:hover:text-foreground hover:bg-white/50 dark:hover:bg-card/40'
          }`}
        >
          <Building2 className="w-4 h-4 shrink-0" />
          <span>Profile Overview</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('health')}
          className={`h-9 px-3.5 rounded-lg text-[13px] inline-flex items-center justify-center gap-2 whitespace-nowrap transition-all ${
            activeTab === 'health'
              ? 'bg-white dark:bg-card text-blue-600 dark:text-blue-400 font-semibold shadow-xs ring-1 ring-slate-200/80 dark:ring-border'
              : 'text-slate-600 dark:text-muted-foreground font-medium hover:text-slate-900 dark:hover:text-foreground hover:bg-white/50 dark:hover:bg-card/40'
          }`}
        >
          <BarChart3 className="w-4 h-4 shrink-0" />
          <span>Business Analytics</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('security')}
          className={`h-9 px-3.5 rounded-lg text-[13px] inline-flex items-center justify-center gap-2 whitespace-nowrap transition-all ${
            activeTab === 'security'
              ? 'bg-white dark:bg-card text-blue-600 dark:text-blue-400 font-semibold shadow-xs ring-1 ring-slate-200/80 dark:ring-border'
              : 'text-slate-600 dark:text-muted-foreground font-medium hover:text-slate-900 dark:hover:text-foreground hover:bg-white/50 dark:hover:bg-card/40'
          }`}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Accounts &amp; Security</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('social')}
          className={`h-9 px-3.5 rounded-lg text-[13px] inline-flex items-center justify-center gap-2 whitespace-nowrap transition-all ${
            activeTab === 'social'
              ? 'bg-white dark:bg-card text-blue-600 dark:text-blue-400 font-semibold shadow-xs ring-1 ring-slate-200/80 dark:ring-border'
              : 'text-slate-600 dark:text-muted-foreground font-medium hover:text-slate-900 dark:hover:text-foreground hover:bg-white/50 dark:hover:bg-card/40'
          }`}
        >
          <Share2 className="w-4 h-4 shrink-0" />
          <span>Social &amp; Channels</span>
        </button>
      </nav>

      {toast && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            toast.isError
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {toast.isError ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}

      {/* =========================================================================
          TAB 1: SYMMETRIC PROFILE OVERVIEW + INTERACTIVE LOGO & QR LIGHTBOXES
      ========================================================================= */}
      {activeTab === 'profile' && !isEditMode && (
        <div className="space-y-5">
          {/* Symmetric 2-Column 4-Card Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
            {/* CARD 1: Core Business Identity & Statutory */}
            <Card className="p-5 rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card shadow-xs hover:border-slate-300/90 dark:hover:border-slate-700 transition-colors flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 border border-blue-200/60 dark:border-blue-800/40 flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-semibold text-slate-900 dark:text-foreground truncate">
                        Core Business Identity &amp; Statutory
                      </h3>
                      <p className="text-[12px] text-muted-foreground truncate">
                        Entity registration, GSTIN, PAN &amp; trade classification
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsEditMode(true)}
                    className="h-8 px-3 rounded-lg border border-border/80 bg-secondary/40 hover:bg-secondary text-xs font-semibold text-foreground inline-flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Edit</span>
                  </button>
                </div>

                <div className="flex items-center gap-4 p-3 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                  <button
                    type="button"
                    onClick={() => setLogoLightboxOpen(true)}
                    className={`${logoShapeClass} border border-slate-200/90 dark:border-border bg-white dark:bg-card flex items-center justify-center overflow-hidden shrink-0 shadow-2xs hover:ring-2 hover:ring-primary/40 cursor-pointer transition-all`}
                    title="Click to inspect / customize Company Logo"
                  >
                    {logoPreview ? (
                      <img src={logoPreview} alt="Logo" className="w-full h-full object-contain p-1" />
                    ) : (
                      <ImageIcon className="w-6 h-6 text-muted-foreground/50" />
                    )}
                  </button>
                  <div className="min-w-0 space-y-1 text-xs">
                    <div className="font-bold text-sm text-foreground truncate">{companyDisplayName}</div>
                    <div className="text-muted-foreground truncate">
                      Legal Entity:{' '}
                      <span className="font-semibold text-foreground">
                        {formData.extended?.legal_name || companyDisplayName}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLogoLightboxOpen(true)}
                      className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Customize Logo Shape / Replace →
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="px-3.5 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">GSTIN</div>
                    <div className="font-mono font-semibold text-[13px] text-foreground mt-0.5 truncate">
                      {formData.firm_gstin_number || 'Unregistered'}
                    </div>
                  </div>
                  <div className="px-3.5 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">PAN Number</div>
                    <div className="font-mono font-semibold text-[13px] text-foreground mt-0.5 truncate">
                      {formData.extended?.pan_number || 'Not set'}
                    </div>
                  </div>
                  <div className="px-3.5 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">State &amp; Code</div>
                    <div className="font-semibold text-[13px] text-foreground mt-0.5 truncate">
                      {formData.firm_state}
                    </div>
                  </div>
                  <div className="px-3.5 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Category</div>
                    <div className="font-semibold text-[13px] text-foreground mt-0.5 truncate">
                      {BUSINESS_TYPES[formData.firm_business_type ?? 1] || 'Retail'} •{' '}
                      {formData.firm_business_category || 'General'}
                    </div>
                  </div>
                </div>
              </div>
            </Card>

            {/* CARD 2: Contact, Office, Web & Digital vCard QR */}
            <Card className="p-5 rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card shadow-xs hover:border-slate-300/90 dark:hover:border-slate-700 transition-colors flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800/40 flex items-center justify-center shrink-0">
                      <MapPin className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-semibold text-slate-900 dark:text-foreground truncate">
                        Contact, Office &amp; Digital vCard QR
                      </h3>
                      <p className="text-[12px] text-muted-foreground truncate">
                        Phone, email, registered address &amp; instant contact QR
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsEditMode(true)}
                    className="h-8 px-3 rounded-lg border border-border/80 bg-secondary/40 hover:bg-secondary text-xs font-semibold text-foreground inline-flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Edit</span>
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch justify-between gap-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs flex-1 min-w-0">
                    <div className="px-3 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                        <Phone className="w-3 h-3" /> Phone
                      </div>
                      <div className="font-mono font-semibold text-[13px] text-foreground mt-0.5 truncate">
                        {formData.firm_phone || 'Not set'}
                      </div>
                      {formData.extended?.secondary_phone && (
                        <div className="text-[10px] font-mono text-muted-foreground truncate">
                          Alt: {formData.extended.secondary_phone}
                        </div>
                      )}
                    </div>
                    <div className="px-3 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Official Email</div>
                      <div className="font-semibold text-[13px] text-foreground truncate mt-0.5" title={formData.firm_email || ''}>
                        {formData.firm_email || 'Not set'}
                      </div>
                    </div>
                    <div className="px-3 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                        <Globe className="w-3 h-3" /> Website
                      </div>
                      <div className="font-semibold text-[13px] text-foreground truncate mt-0.5">
                        {formData.extended?.website || 'Not configured'}
                      </div>
                    </div>
                    <div className="px-3 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">City &amp; PIN</div>
                      <div className="font-semibold text-[13px] text-foreground mt-0.5 truncate">
                        {[formData.extended?.city, formData.firm_pincode].filter(Boolean).join(' — ') || 'Not set'}
                      </div>
                    </div>
                    <div className="sm:col-span-2 px-3.5 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Registered Address</div>
                      <div className="text-[12.5px] text-foreground whitespace-pre-line mt-0.5 leading-relaxed">
                        {formData.firm_address || 'Add your registered business address in Edit mode.'}
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-border shadow-2xs flex flex-col items-center justify-center shrink-0 mx-auto sm:mx-0">
                    <InteractiveQrCode
                      value={vCardPayload}
                      title={`${companyDisplayName} — Digital vCard`}
                      subtitle="Scan with any phone camera to save business phone, email & address"
                      captionText={formData.firm_phone || formData.firm_email || companyDisplayName}
                      shareMessage={`${companyDisplayName}\nPhone: ${formData.firm_phone || '-'}\nEmail: ${formData.firm_email || '-'}\nAddress: ${formData.firm_address || '-'}`}
                      fileName={`${companyDisplayName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-vcard-qr.png`}
                      size={112}
                    />
                    <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 mt-1.5">
                      Scan Digital Card
                    </span>
                  </div>
                </div>
              </div>
            </Card>

            {/* CARD 3: Bank & UPI Settlement Desk */}
            <Card className="p-5 rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card shadow-xs hover:border-slate-300/90 dark:hover:border-slate-700 transition-colors flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-800/40 flex items-center justify-center shrink-0">
                      <CreditCard className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-[15px] font-semibold text-slate-900 dark:text-foreground truncate">
                          Bank &amp; UPI Settlement Desk
                        </h3>
                        <Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0">
                          {linkedBankLedgers.length} Bank{linkedBankLedgers.length === 1 ? '' : 's'}
                        </Badge>
                      </div>
                      <p className="text-[12px] text-muted-foreground truncate">
                        Primary invoice settlement account &amp; instant UPI QR collection
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCurrentRoute('banking-banks')}
                    className="h-8 px-3 rounded-lg border border-border/80 bg-secondary/40 hover:bg-secondary text-xs font-semibold text-blue-600 dark:text-blue-400 shrink-0 transition-colors"
                  >
                    Cash &amp; Bank →
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch justify-between gap-4">
                  <div className="space-y-2.5 text-xs flex-1 min-w-0">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="px-3 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Bank Name</div>
                        <div className="font-semibold text-[13px] text-foreground mt-0.5 truncate">
                          {displayedBankName || 'Not set'}
                        </div>
                      </div>
                      <div className="px-3 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Account Number</div>
                        <div className="flex items-center gap-1.5 font-mono font-semibold text-[13px] text-foreground mt-0.5">
                          <span className="truncate">{maskedAccount(displayedBankAccNo)}</span>
                          {displayedBankAccNo && (
                            <button
                              type="button"
                              onClick={() => setShowFullAccountNo((v) => !v)}
                              className="text-muted-foreground hover:text-foreground shrink-0"
                              title={showFullAccountNo ? 'Mask' : 'Reveal'}
                            >
                              {showFullAccountNo ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="px-3 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">IFSC Code</div>
                        <div className="font-mono font-semibold text-[13px] text-foreground mt-0.5 truncate">
                          {displayedBankIfsc || '—'}
                        </div>
                      </div>
                      <div className="px-3 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Business UPI ID</div>
                        <div className="font-mono font-semibold text-[13px] text-blue-600 dark:text-blue-400 mt-0.5 truncate">
                          {effectiveUpiId || 'Not set'}
                        </div>
                      </div>
                    </div>

                    {linkedBankLedgers.length > 0 && (
                      <div className="pt-1.5 border-t border-border/60 space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Active Bank Ledgers (Synced from Cash &amp; Bank)
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {linkedBankLedgers.map((bank) => {
                            const isPrimary =
                              Boolean(formData.firm_bank_account_number && formData.firm_bank_account_number === bank.account_number) ||
                              (!formData.firm_bank_account_number && bank.is_default === 1);
                            return (
                              <button
                                key={bank.account_id}
                                type="button"
                                disabled={isSaving}
                                onClick={() => void handleSetPrimaryInvoiceBank(bank)}
                                title="Set as Primary Invoice Bank & Sync UPI/Account Details"
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                                  isPrimary
                                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-semibold'
                                    : 'bg-secondary/40 border-border text-foreground hover:bg-secondary'
                                }`}
                              >
                                <span className="truncate max-w-[140px]">
                                  {bank.account_name}
                                  {bank.account_number ? ` (••${bank.account_number.slice(-4)})` : ''}
                                </span>
                                {isPrimary ? (
                                  <span className="text-[9px] uppercase font-bold">Primary</span>
                                ) : (
                                  <span className="text-[9px] text-blue-600 dark:text-blue-400">Set Primary</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <label className="inline-flex items-center gap-2 pt-1 cursor-pointer text-[11.5px] font-medium text-foreground">
                      <input
                        type="checkbox"
                        checked={showUpiOnInvoices}
                        onChange={(e) => void handleToggleShowUpiOnInvoice(e.target.checked)}
                        className="rounded accent-emerald-600"
                      />
                      <span>Show Scannable UPI QR on Printed &amp; PDF Invoices</span>
                    </label>
                  </div>

                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-border shadow-2xs flex flex-col items-center justify-center shrink-0 min-w-[144px] mx-auto sm:mx-0">
                    {upiQrDataUrl ? (
                      <>
                        <InteractiveQrCode
                          src={upiQrDataUrl}
                          title={`${companyDisplayName} — Business UPI QR`}
                          subtitle="Scan with GPay, PhonePe, Paytm, or BHIM (click to enlarge)"
                          captionText={`UPI ID: ${effectiveUpiId}`}
                          shareMessage={`Pay ${companyDisplayName} directly via UPI: ${effectiveUpiId}`}
                          fileName={`${companyDisplayName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-upi-qr.png`}
                          size={112}
                        />
                        <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 mt-1.5">
                          Click QR to Enlarge
                        </span>
                      </>
                    ) : (
                      <div className="py-5 px-3 text-center space-y-1.5">
                        <QrCode className="w-8 h-8 mx-auto text-muted-foreground/50" />
                        <div className="text-[11px] font-medium text-muted-foreground">Add UPI ID to generate QR</div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </Card>

            {/* CARD 4: Invoice Branding, Signatory & Custom Metadata Fields */}
            <Card className="p-5 rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card shadow-xs hover:border-slate-300/90 dark:hover:border-slate-700 transition-colors flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 border border-purple-200/60 dark:border-purple-800/40 flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-semibold text-slate-900 dark:text-foreground truncate">
                        Invoice Branding, Signatory &amp; Custom Fields
                      </h3>
                      <p className="text-[12px] text-muted-foreground truncate">
                        Document series prefixes, authorized stamp &amp; statutory badges
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingCustomFields((v) => !v)}
                    className="h-8 px-3 rounded-lg border border-border/80 bg-secondary/40 hover:bg-secondary text-xs font-semibold text-foreground shrink-0 transition-colors"
                  >
                    {editingCustomFields ? 'Close Editor' : 'Customize Fields'}
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch justify-between gap-4">
                  <div className="grid grid-cols-2 gap-3 text-xs flex-1 w-full">
                    <div className="px-3.5 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75 flex flex-col justify-center">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Invoice Prefix</div>
                      <div className="font-mono font-bold text-sm text-foreground mt-0.5">
                        {formData.firm_invoice_prefix || 'INV'}
                      </div>
                    </div>
                    <div className="px-3.5 py-2.5 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75 flex flex-col justify-center">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Tax Prefix</div>
                      <div className="font-mono font-bold text-sm text-foreground mt-0.5">
                        {formData.firm_tax_invoice_prefix || 'TAX'}
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-border shadow-2xs flex flex-col items-center justify-center min-w-[168px] min-h-[96px] mx-auto sm:mx-0">
                    {signaturePreview ? (
                      <button
                        type="button"
                        onClick={() => setSignatureLightboxOpen(true)}
                        className="cursor-pointer hover:opacity-85 transition-opacity flex flex-col items-center gap-1"
                        title="Click to inspect, clean background, replace or remove signature"
                      >
                        <img
                          src={signaturePreview}
                          alt="Authorized Signature"
                          className="max-h-14 max-w-[135px] object-contain"
                        />
                        <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                          Manage Signature →
                        </span>
                      </button>
                    ) : canManageSignature ? (
                      <button
                        type="button"
                        onClick={() => setSignatureLightboxOpen(true)}
                        className="text-center text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                      >
                        <PenTool className="w-5 h-5 mx-auto mb-1 opacity-60" />
                        <span className="text-[11px] font-semibold">Upload Signature</span>
                      </button>
                    ) : (
                      <div className="text-center text-muted-foreground">
                        <Lock className="w-4 h-4 mx-auto mb-1 opacity-60" />
                        <span className="text-[10.5px] font-semibold">Owner Managed</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Up to 3 Customizable Business Metadata Fields */}
                {editingCustomFields ? (
                  <div className="space-y-2 pt-2 border-t border-border/60 text-xs">
                    {customFields.map((cf, idx) => (
                      <div key={cf.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={cf.visible}
                          onChange={(e) => {
                            const next = [...customFields];
                            next[idx] = { ...cf, visible: e.target.checked };
                            setCustomFields(next);
                          }}
                          className="rounded accent-primary"
                        />
                        <input
                          type="text"
                          value={cf.label}
                          onChange={(e) => {
                            const next = [...customFields];
                            next[idx] = { ...cf, label: e.target.value };
                            setCustomFields(next);
                          }}
                          placeholder="Field label"
                          className="w-36 bg-secondary/40 border border-border rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                        />
                        <input
                          type="text"
                          value={cf.value}
                          onChange={(e) => {
                            const next = [...customFields];
                            next[idx] = { ...cf, value: e.target.value };
                            setCustomFields(next);
                          }}
                          placeholder="Value (e.g. UDYAM-KA-...)"
                          className="flex-1 bg-secondary/40 border border-border rounded-lg px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    ))}
                    <div className="flex justify-end gap-2 pt-1">
                      <Button size="sm" variant="outline" onClick={() => setEditingCustomFields(false)} className="h-8 px-3 rounded-lg text-xs font-semibold">
                        Cancel
                      </Button>
                      <Button size="sm" onClick={() => void handleSaveCustomFields()} className="h-8 px-3 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white">
                        Save Metadata
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-border/60 text-xs">
                    {customFields
                      .filter((f) => f.visible)
                      .map((cf) => (
                        <div key={cf.id} className="px-3 py-2 rounded-xl bg-slate-50/85 dark:bg-secondary/30 border border-slate-200/75 dark:border-border/75">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground truncate">
                            {cf.label}
                          </div>
                          <div className="font-mono font-semibold text-foreground truncate mt-0.5">
                            {cf.value || 'Not added'}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}

      {activeTab === 'profile' && isEditMode && (
        <form onSubmit={handleSaveProfile} className="space-y-6">
          <div className="flex items-center justify-between bg-card border border-border rounded-xl p-3 px-4">
            <div className="text-xs font-semibold text-foreground">
              Editing Company Profile &amp; Branding for <span className="font-bold">{companyDisplayName}</span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsEditMode(false)}
                className="h-9 px-3.5 rounded-lg text-[13px] font-semibold"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSaving}
                className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-semibold gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSaving ? 'Saving...' : 'Save Profile & Branding'}</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 space-y-4">
              <Card className="p-5 bg-card border-border shadow-xs space-y-4">
                <h3 className="text-sm font-bold text-foreground border-b border-border pb-2">
                  General Business Identity &amp; Tax Registration
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold mb-1">Company / Trade Name *</label>
                    <input
                      type="text"
                      required
                      value={formData.firm_name}
                      onChange={(e) => setFormData({ ...formData, firm_name: e.target.value })}
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Registered Legal Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Acme Retail Pvt Ltd"
                      value={formData.extended?.legal_name || ''}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          extended: { ...(formData.extended || {}), legal_name: e.target.value },
                        })
                      }
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">GSTIN Number</label>
                    <input
                      type="text"
                      placeholder="e.g. 29ABCDE1234F1Z5"
                      value={formData.firm_gstin_number || ''}
                      onChange={(e) => {
                        const gst = e.target.value.toUpperCase();
                        setFormData((prev) => ({
                          ...prev,
                          firm_gstin_number: gst,
                          extended: {
                            ...(prev.extended || {}),
                            pan_number:
                              prev.extended?.pan_number ||
                              (gst.length >= 12 ? gst.slice(2, 12) : ''),
                          },
                        }));
                      }}
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground font-mono uppercase focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">PAN Number</label>
                    <input
                      type="text"
                      placeholder="e.g. ABCDE1234F"
                      value={formData.extended?.pan_number || ''}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          extended: {
                            ...(formData.extended || {}),
                            pan_number: e.target.value.toUpperCase(),
                          },
                        })
                      }
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground font-mono uppercase focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">State of Supply *</label>
                    <ModernSelect
                      value={formData.firm_state}
                      onChange={(e) => setFormData({ ...formData, firm_state: e.target.value })}
                      required
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                    >
                      {INDIAN_STATES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </ModernSelect>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Business Type &amp; Category</label>
                    <div className="flex gap-2">
                      <ModernSelect
                        value={formData.firm_business_type ?? 1}
                        onChange={(e) =>
                          setFormData({ ...formData, firm_business_type: Number(e.target.value) })
                        }
                        className="w-1/2 bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                      >
                        <option value={1}>Retail</option>
                        <option value={2}>Wholesale</option>
                        <option value={3}>Service</option>
                        <option value={4}>Manufacturing</option>
                      </ModernSelect>
                      <input
                        type="text"
                        placeholder="Category"
                        value={formData.firm_business_category || ''}
                        onChange={(e) =>
                          setFormData({ ...formData, firm_business_category: e.target.value })
                        }
                        className="w-1/2 bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Primary Business Phone</label>
                    <input
                      type="text"
                      placeholder="+91 XXXXX XXXXX"
                      value={formData.firm_phone || ''}
                      onChange={(e) => setFormData({ ...formData, firm_phone: e.target.value })}
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground font-mono focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Secondary Phone</label>
                    <input
                      type="text"
                      placeholder="Optional"
                      value={formData.extended?.secondary_phone || ''}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          extended: {
                            ...(formData.extended || {}),
                            secondary_phone: e.target.value,
                          },
                        })
                      }
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground font-mono focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Official Email</label>
                    <input
                      type="email"
                      placeholder="billing@company.com"
                      value={formData.firm_email || ''}
                      onChange={(e) => setFormData({ ...formData, firm_email: e.target.value })}
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Website URL</label>
                    <input
                      type="text"
                      placeholder="https://mybusiness.in"
                      value={formData.extended?.website || ''}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          extended: { ...(formData.extended || {}), website: e.target.value },
                        })
                      }
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">City</label>
                    <input
                      type="text"
                      placeholder="e.g. Bengaluru"
                      value={formData.extended?.city || ''}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          extended: { ...(formData.extended || {}), city: e.target.value },
                        })
                      }
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">PIN Code</label>
                    <input
                      type="text"
                      placeholder="e.g. 560001"
                      value={formData.firm_pincode || ''}
                      onChange={(e) => setFormData({ ...formData, firm_pincode: e.target.value })}
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground font-mono focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold mb-1 text-xs">Registered Business Address</label>
                  <textarea
                    rows={2}
                    value={formData.firm_address || ''}
                    onChange={(e) => setFormData({ ...formData, firm_address: e.target.value })}
                    placeholder="Shop / Unit #, Street, Area..."
                    className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-xs text-foreground focus:outline-none"
                  />
                </div>
              </Card>

              <Card className="p-5 bg-card border-border shadow-xs space-y-4">
                <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-emerald-600" />
                  <span>Bank Details, UPI QR &amp; Invoice Prefixes</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold mb-1">Bank Name</label>
                    <input
                      type="text"
                      value={formData.firm_bank_name || ''}
                      onChange={(e) => setFormData({ ...formData, firm_bank_name: e.target.value })}
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Account Number</label>
                    <input
                      type="text"
                      value={formData.firm_bank_account_number || ''}
                      onChange={(e) =>
                        setFormData({ ...formData, firm_bank_account_number: e.target.value })
                      }
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground font-mono focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">IFSC Code</label>
                    <input
                      type="text"
                      value={formData.firm_bank_ifsc_code || ''}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          firm_bank_ifsc_code: e.target.value.toUpperCase(),
                        })
                      }
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground font-mono uppercase focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">UPI ID (Auto-syncs Invoice QR)</label>
                    <input
                      type="text"
                      placeholder="business@upi"
                      value={formData.firm_upi_bank_account_number || ''}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          firm_upi_bank_account_number: e.target.value,
                        })
                      }
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Sale Invoice Prefix</label>
                    <input
                      type="text"
                      value={formData.firm_invoice_prefix || 'INV'}
                      onChange={(e) =>
                        setFormData({ ...formData, firm_invoice_prefix: e.target.value })
                      }
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground font-mono focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Tax Invoice Prefix</label>
                    <input
                      type="text"
                      value={formData.firm_tax_invoice_prefix || 'TAX'}
                      onChange={(e) =>
                        setFormData({ ...formData, firm_tax_invoice_prefix: e.target.value })
                      }
                      className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground font-mono focus:outline-none"
                    />
                  </div>
                </div>
              </Card>
            </div>

            <div className="space-y-4">
              <Card className="p-5 rounded-xl bg-card border-border shadow-xs space-y-4 text-center">
                <h3 className="text-[15px] font-semibold text-foreground">
                  Business Logo
                </h3>
                <div className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-border rounded-xl bg-secondary/20 min-h-[140px]">
                  {logoPreview ? (
                    <img src={logoPreview} alt="Logo" className="max-h-24 max-w-full object-contain mb-3 rounded-lg" />
                  ) : (
                    <ImageIcon className="w-10 h-10 text-muted-foreground/60 mb-2" />
                  )}
                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    <label className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-semibold cursor-pointer transition-colors shadow-xs">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{logoPreview ? 'Change Logo' : 'Upload Logo'}</span>
                      <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!logoPreview}
                      onClick={() => void handleRemoveLogo()}
                      className="h-9 px-3.5 rounded-lg text-[13px] font-semibold gap-1.5 text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove Logo</span>
                    </Button>
                  </div>
                </div>
              </Card>

              <Card className="p-5 rounded-xl bg-card border-border shadow-xs space-y-4 text-center">
                <div className="flex items-center justify-center gap-2">
                  <h3 className="text-[15px] font-semibold text-foreground">
                    Authorized Signature
                  </h3>
                  {!canManageSignature && (
                    <Badge variant="outline" className="text-[10px] gap-1 text-amber-600 border-amber-500/30">
                      <Lock className="w-2.5 h-2.5" /> Owner Only
                    </Badge>
                  )}
                </div>
                <div className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-border rounded-xl bg-secondary/20 min-h-[140px] gap-3">
                  {signaturePreview ? (
                    <div
                      className="p-2 rounded-lg border border-border/70 bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%,transparent_75%,#f1f5f9_75%,#f1f5f9),linear-gradient(45deg,#f1f5f9_25%,transparent_25%,transparent_75%,#f1f5f9_75%,#f1f5f9)] bg-[length:12px_12px] bg-[position:0_0,6px_6px] dark:bg-[linear-gradient(45deg,#1e293b_25%,transparent_25%,transparent_75%,#1e293b_75%,#1e293b),linear-gradient(45deg,#1e293b_25%,transparent_25%,transparent_75%,#1e293b_75%,#1e293b)]"
                    >
                      <img
                        src={signaturePreview}
                        alt="Signature"
                        className="max-h-16 max-w-full object-contain"
                      />
                    </div>
                  ) : (
                    <PenTool className="w-8 h-8 text-muted-foreground/60" />
                  )}

                  <div className="grid grid-cols-2 gap-2 w-full">
                    <label
                      className={`inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg text-[13px] font-semibold transition-colors shadow-xs ${
                        canManageSignature && !cleaningSig
                          ? 'bg-blue-600 hover:bg-blue-700 text-white cursor-pointer'
                          : 'bg-muted text-muted-foreground opacity-60 cursor-not-allowed pointer-events-none'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{signaturePreview ? 'Change Signature' : 'Upload Signature'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={!canManageSignature || cleaningSig}
                        onChange={handleSignatureUpload}
                        className="hidden"
                      />
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!signaturePreview || !canManageSignature || cleaningSig}
                      onClick={() => void handleRemoveSignature()}
                      className="h-9 px-3 rounded-lg text-[13px] font-semibold gap-1.5 text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove Signature</span>
                    </Button>
                  </div>

                  <div className="w-full pt-2 border-t border-border/60 flex flex-col gap-2 text-left">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoCleanSig}
                        disabled={!canManageSignature}
                        onChange={(e) => setAutoCleanSig(e.target.checked)}
                        className="rounded accent-blue-600"
                      />
                      <span>Auto-Clean Paper Background (Transparent Ink)</span>
                    </label>
                    {signaturePreview && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!canManageSignature || cleaningSig}
                        onClick={() => void handleCleanExistingSignature()}
                        className="h-8 w-full rounded-lg text-xs font-semibold gap-1.5 text-indigo-600 dark:text-indigo-400 border-indigo-500/30 hover:bg-indigo-500/10"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {cleaningSig ? 'Cleaning Paper Background...' : 'Clean White Background (Transparent Ink)'}
                        </span>
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            </div>
          </div>
        </form>
      )}

      {/* =========================================================================
          TAB 2: DEEP BUSINESS & APP WORKINGS ANALYTICS ENGINE
      ========================================================================= */}
      {activeTab === 'health' && (
        <CompanyAnalyticsEngine
          companyName={companyDisplayName}
          onNotify={notify}
          period={healthPeriod}
          onPeriodChange={setHealthPeriod}
          customStart={healthStart}
          onCustomStartChange={setHealthStart}
          customEnd={healthEnd}
          onCustomEndChange={setHealthEnd}
          showTableCounts={healthShowTableCounts}
          onShowTableCountsChange={setHealthShowTableCounts}
        />
      )}

      {/* =========================================================================
          TAB 3: CENTRAL GOOGLE, NON-COLLIDING 2FA & UNIFORM RBAC ACCOUNTS
      ========================================================================= */}
      {activeTab === 'security' && (
        <AccountSecurityTab
          currentUser={currentUser}
          users={users}
          isOwner={isOwner}
          googleStatus={googleStatus}
          googleBusy={googleBusy}
          syncStatus={syncStatus}
          syncBusy={syncBusy}
          onGoogleConnectOrSwitch={handleGoogleConnectOrSwitch}
          onGoogleBackupNow={handleGoogleBackupNow}
          onGoogleSignOut={handleGoogleSignOut}
          onChangeSyncMode={handleChangeSyncMode}
          onRefreshState={loadAccountAndSyncState}
          onSwitchOperator={handleSwitchOperator}
          onOpenAddStaff={() => {
            setEditingStaffUser(null);
            setStaffModalOpen(true);
          }}
          onEditStaffUser={(u) => {
            setEditingStaffUser(u);
            setStaffModalOpen(true);
          }}
          onOpenCredModal={() => setIsCredModalOpen(true)}
          onUpdateCurrentUser={setCurrentUser}
          onUpdateUserPin={setUserPin}
          onNotify={notify}
        />
      )}

      {/* =========================================================================
          TAB 4: OMNICHANNEL SOCIAL CONNECTIONS & PUBLISHER
      ========================================================================= */}
      {activeTab === 'social' && (
        <CompanySocialHub companyName={companyDisplayName} onNotify={notify} />
      )}

      {/* Staff Add / Edit Modal (shared enterprise RBAC modal) */}
      <AddEditStaffUserModal
        isOpen={staffModalOpen}
        editingUser={editingStaffUser}
        actorRole={normalizeRole(currentUser?.role)}
        onClose={() => {
          setStaffModalOpen(false);
          setEditingStaffUser(null);
        }}
        onSaved={() => {
          setStaffModalOpen(false);
          setEditingStaffUser(null);
          void loadAccountAndSyncState();
          void reloadAuthUsers();
          notify('Staff user account saved to SQLite!');
        }}
      />

      {/* PIN / Password prompt when switching operators */}
      {switchPinPromptUser && (
        <div
          onClick={() => setSwitchPinPromptUser(null)}
          className="fixed inset-0 z-[80] bg-black/60 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-xl shadow-2xl max-w-sm w-full p-5 space-y-3 text-foreground"
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="font-bold text-sm">
                Authenticate Switch to {switchPinPromptUser.username}
              </h3>
              <button
                type="button"
                onClick={() => setSwitchPinPromptUser(null)}
                className="text-muted-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Enter this operator&apos;s PIN or login password to switch active session.
            </p>
            <input
              type="password"
              autoFocus
              value={switchSecretInput}
              onChange={(e) => setSwitchSecretInput(e.target.value)}
              placeholder="PIN or Password"
              className="w-full bg-secondary/40 border border-border rounded-lg p-2.5 text-sm font-mono"
            />
            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setSwitchPinPromptUser(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={switchBusy || !switchSecretInput.trim()}
                onClick={() => void handleSwitchOperator(switchPinPromptUser, switchSecretInput)}
                className="bg-blue-600 text-white font-bold"
              >
                Confirm Switch
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Company Logo Lightbox Modal */}
      {logoLightboxOpen && (
        <div
          onClick={() => setLogoLightboxOpen(false)}
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-xl max-w-md w-full p-6 space-y-5 shadow-2xl text-foreground"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-[15px] font-semibold text-foreground">{companyDisplayName} — Company Logo</h3>
                <p className="text-[12px] text-muted-foreground">
                  Synced across Invoices, Online Store, Posters &amp; Digital Cards
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLogoLightboxOpen(false)}
                className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex justify-center">
              <div
                className={`${
                  logoShape === 'circle'
                    ? 'w-48 h-48 rounded-full'
                    : logoShape === 'banner'
                      ? 'w-72 h-40 rounded-2xl'
                      : 'w-48 h-48 rounded-2xl'
                } border border-border bg-white p-4 flex items-center justify-center overflow-hidden shadow-xs`}
              >
                {logoPreview ? (
                  <img src={logoPreview} alt="Company Logo" className="w-full h-full object-contain" />
                ) : (
                  <div className="text-center text-muted-foreground">
                    <ImageIcon className="w-12 h-12 mx-auto mb-1 opacity-50" />
                    <span className="text-xs font-semibold">No Logo Uploaded</span>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Logo Display Shape
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['square', 'Rounded Square'],
                    ['circle', 'Circle'],
                    ['banner', 'Full Banner'],
                  ] as const
                ).map(([shape, lbl]) => (
                  <button
                    key={shape}
                    type="button"
                    onClick={() => void handleSaveLogoShape(shape)}
                    className={`py-2 px-2.5 rounded-lg border font-semibold transition-all ${
                      logoShape === shape
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-secondary/40 text-foreground border-border hover:bg-secondary'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <label className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-bold cursor-pointer hover:opacity-90">
                <Upload className="w-3.5 h-3.5" />
                <span>{logoPreview ? 'Replace Logo' : 'Upload Logo'}</span>
                <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
              </label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!logoPreview}
                onClick={handleDownloadLogoPng}
                className="h-9 text-xs gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download PNG</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!logoPreview}
                onClick={() => void handleRemoveLogo()}
                className="h-9 text-xs gap-1.5 text-rose-600 border-rose-500/30"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Authorized Signature Lightbox Modal */}
      {signatureLightboxOpen && (
        <div
          onClick={() => setSignatureLightboxOpen(false)}
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl text-foreground"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-[15px] font-semibold text-foreground">
                  {companyDisplayName} — Authorized Signature
                </h3>
                <p className="text-[12px] text-muted-foreground">
                  Synced with Print &amp; Templates across all GST bills &amp; vouchers
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSignatureLightboxOpen(false)}
                className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex justify-center">
              <div className="w-full h-40 rounded-xl border border-border p-4 flex items-center justify-center overflow-hidden bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%,transparent_75%,#f1f5f9_75%,#f1f5f9),linear-gradient(45deg,#f1f5f9_25%,transparent_25%,transparent_75%,#f1f5f9_75%,#f1f5f9)] bg-[length:14px_14px] bg-[position:0_0,7px_7px] dark:bg-[linear-gradient(45deg,#1e293b_25%,transparent_25%,transparent_75%,#1e293b_75%,#1e293b),linear-gradient(45deg,#1e293b_25%,transparent_25%,transparent_75%,#1e293b_75%,#1e293b)]">
                {signaturePreview ? (
                  <img
                    src={signaturePreview}
                    alt="Authorized Signature"
                    className="max-h-32 max-w-full object-contain"
                  />
                ) : (
                  <div className="text-center text-muted-foreground">
                    <PenTool className="w-10 h-10 mx-auto mb-1 opacity-50" />
                    <span className="text-xs font-semibold">No Signature Uploaded</span>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCleanSig}
                  disabled={!canManageSignature}
                  onChange={(e) => setAutoCleanSig(e.target.checked)}
                  className="rounded accent-blue-600"
                />
                <span>Auto-Clean Paper Background (Transparent Ink) on upload</span>
              </label>

              {signaturePreview && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canManageSignature || cleaningSig}
                  onClick={() => void handleCleanExistingSignature()}
                  className="h-9 w-full rounded-lg text-xs font-semibold gap-1.5 text-indigo-600 dark:text-indigo-400 border-indigo-500/30 hover:bg-indigo-500/10"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {cleaningSig ? 'Cleaning Background...' : 'Clean White Background (Transparent Ink)'}
                  </span>
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <label
                className={`inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg text-xs font-bold ${
                  canManageSignature && !cleaningSig
                    ? 'bg-primary text-primary-foreground cursor-pointer hover:opacity-90'
                    : 'bg-muted text-muted-foreground opacity-60 cursor-not-allowed pointer-events-none'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{signaturePreview ? 'Replace' : 'Upload'}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={!canManageSignature || cleaningSig}
                  onChange={handleSignatureUpload}
                  className="hidden"
                />
              </label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!signaturePreview}
                onClick={handleDownloadSignaturePng}
                className="h-9 text-xs gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download PNG</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!signaturePreview || !canManageSignature || cleaningSig}
                onClick={() => void handleRemoveSignature()}
                className="h-9 text-xs gap-1.5 text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove Signature</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Switch Company Quick Modal */}
      {switchCompanyModalOpen && (
        <div
          onClick={() => setSwitchCompanyModalOpen(false)}
          className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-xl max-w-md w-full p-5 space-y-4 shadow-2xl text-foreground"
          >
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h3 className="text-[15px] font-semibold flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-primary" />
                <span>Registered Companies ({companies.length})</span>
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSwitchCompanyModalOpen(false);
                    setCreateModalOpen(true);
                  }}
                  className="text-xs font-bold text-primary hover:underline"
                >
                  + New Company
                </button>
                <button
                  type="button"
                  onClick={() => setSwitchCompanyModalOpen(false)}
                  className="text-muted-foreground"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {companies.map((c) => {
                const isActive = c.id === activeCompany?.id;
                return (
                  <div
                    key={c.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${
                      isActive ? 'bg-blue-500/10 border-blue-500/40' : 'bg-secondary/30 border-border'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg border border-border bg-background flex items-center justify-center overflow-hidden shrink-0">
                        {c.logoDataUrl ? (
                          <img src={c.logoDataUrl} alt={c.name} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[11px] font-bold text-primary">
                            {c.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-foreground truncate">
                          {c.name}{' '}
                          {c.fiscalYearLabel && (
                            <span className="text-[10px] font-mono text-muted-foreground">
                              ({c.fiscalYearLabel})
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate">
                          {c.state} {c.gstin ? `• ${c.gstin}` : ''}
                        </div>
                      </div>
                    </div>
                    {isActive ? (
                      <Badge className="bg-blue-600 text-white text-[10px] shrink-0">Active</Badge>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSwitchCompanyModalOpen(false);
                          void switchCompany(c.id);
                        }}
                        className="h-8 px-3 rounded-lg text-xs font-semibold shrink-0"
                      >
                        Switch
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <CloudCredentialsModal isOpen={isCredModalOpen} onClose={() => setIsCredModalOpen(false)} />
    </div>
  );
};
