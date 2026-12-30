import { create } from 'zustand';
import {
  DEFAULT_PRINT_CONFIG,
  PrintConfig,
} from '../types/print';

export interface SystemPrinterInfo {
  name: string;
  displayName?: string;
  description?: string;
  status?: number;
  isDefault?: boolean;
}

interface PrintStoreState {
  config: PrintConfig;
  printers: SystemPrinterInfo[];
  loaded: boolean;
  saving: boolean;
  isPrinting: boolean;
  lastPrintError: string | null;

  loadConfig: () => Promise<void>;
  updateConfig: (partial: Partial<PrintConfig>) => Promise<void>;
  updateCustomTitle: (key: keyof PrintConfig['customTitles'], value: string) => Promise<void>;
  resetConfig: () => Promise<void>;
  loadPrinters: () => Promise<void>;
  setBusinessUpi: (upiId: string, payeeName?: string) => Promise<void>;
  setPrinting: (v: boolean) => void;
  setLastPrintError: (msg: string | null) => void;
}

const STORAGE_KEY = 'billing_print_config_v2';
const LEGACY_BLOB_MAX_BYTES = 100 * 1024;

/** Safely removes oversized (> 100 KB) legacy base64 blob keys from localStorage on startup. */
export function purgeOversizedLegacyLocalStorageBlobs(): number {
  let removed = 0;
  try {
    if (typeof localStorage === 'undefined') return 0;
    const keysToCheck: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        key === 'print_config_v2' ||
        key === STORAGE_KEY ||
        key === 'company_logo_data_url' ||
        key === 'setting_company_logo_data_url' ||
        key === 'setting_company_signature_data_url' ||
        key.startsWith('company_logo_') ||
        key.startsWith('company_sig_') ||
        key.startsWith('company_signature_') ||
        key === 'company_sig' ||
        key === 'company_signature'
      ) {
        keysToCheck.push(key);
      }
    }
    for (const key of keysToCheck) {
      const val = localStorage.getItem(key);
      if (val && val.length > LEGACY_BLOB_MAX_BYTES) {
        localStorage.removeItem(key);
        removed++;
      }
    }
  } catch {
    // ignore storage access errors
  }
  return removed;
}

const OLD_DEFAULT_NOTE_V2 =
  'Note: Keep this bill safe. Goods once sold will not be taken back or exchanged.';
const NEW_DEFAULT_NOTE_V3 = 'Note: Keep this bill safe.';

/**
 * One-time versioned migration to canonical v5 print defaults
 * (Rule-7 Statutory 15-Col Regular default + GST Tax Invoice Pro Thermal default + universal toggles).
 * Preserves machine/company hardware settings, printers, routing, UPI ID, logo, signature, templateColors & custom notes.
 * Never overwrites preferences once printDefaultsVersion >= 5.
 */
export function migratePrintConfigToV2(
  raw: Partial<PrintConfig> | null | undefined
): PrintConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PRINT_CONFIG };
  const currentVer = Number(raw.printDefaultsVersion || 0);
  if (currentVer >= 5) {
    return mergeWithDefaults(raw);
  }
  const existingNote = String(raw.thermalFooterText ?? '').trim();
  const shouldReplaceNote = !existingNote || existingNote === OLD_DEFAULT_NOTE_V2;
  const existingGreeting = String(raw.thermalGreetingText ?? '').trim();
  return {
    ...DEFAULT_PRINT_CONFIG,
    // Preserve machine/company-specific selections & customizations
    thermalPrinterName: raw.thermalPrinterName || '',
    defaultRegularPrinter: raw.defaultRegularPrinter || '',
    thermalPageSize: raw.thermalPageSize || DEFAULT_PRINT_CONFIG.thermalPageSize,
    thermalCustomWidthMm: raw.thermalCustomWidthMm ?? DEFAULT_PRINT_CONFIG.thermalCustomWidthMm,
    thermalCustomChars: raw.thermalCustomChars ?? DEFAULT_PRINT_CONFIG.thermalCustomChars,
    thermalEngine: raw.thermalEngine || DEFAULT_PRINT_CONFIG.thermalEngine,
    thermalDarkness: raw.thermalDarkness || DEFAULT_PRINT_CONFIG.thermalDarkness,
    thermalExtraLines: raw.thermalExtraLines ?? DEFAULT_PRINT_CONFIG.thermalExtraLines,
    thermalCopies: raw.thermalCopies ?? DEFAULT_PRINT_CONFIG.thermalCopies,
    thermalAutoCut: raw.thermalAutoCut ?? DEFAULT_PRINT_CONFIG.thermalAutoCut,
    thermalOpenCashDrawer: raw.thermalOpenCashDrawer ?? DEFAULT_PRINT_CONFIG.thermalOpenCashDrawer,
    paperSize: raw.paperSize || DEFAULT_PRINT_CONFIG.paperSize,
    orientation: raw.orientation || DEFAULT_PRINT_CONFIG.orientation,
    copies: raw.copies ?? DEFAULT_PRINT_CONFIG.copies,
    templateColors: raw.templateColors || {},
    moduleRouting: raw.moduleRouting || DEFAULT_PRINT_CONFIG.moduleRouting,
    upiId: raw.upiId || '',
    upiPayeeName: raw.upiPayeeName || '',
    logoDataUrl: raw.logoDataUrl || '',
    signatureDataUrl: raw.signatureDataUrl || '',
    thermalFooterText: shouldReplaceNote ? NEW_DEFAULT_NOTE_V3 : raw.thermalFooterText || NEW_DEFAULT_NOTE_V3,
    thermalGreetingText: existingGreeting || DEFAULT_PRINT_CONFIG.thermalGreetingText,
    regularTheme: 'regular_rule7_statutory',
    thermalTheme: 'thermal_gst_pro_boxed',
    printDefaultsVersion: 5,
  };
}

function mergeWithDefaults(raw: Partial<PrintConfig> | null | undefined): PrintConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PRINT_CONFIG };
  const normalizedTheme =
    (raw.regularTheme as string) === 'vyapar'
      ? 'bgs-standard'
      : raw.regularTheme || DEFAULT_PRINT_CONFIG.regularTheme;
  return {
    ...DEFAULT_PRINT_CONFIG,
    ...raw,
    posDefaultPrintMode: raw.posDefaultPrintMode || 'thermal',
    regularTheme: normalizedTheme,
    copyLabels: Array.isArray(raw.copyLabels) && raw.copyLabels.length === 3
      ? (raw.copyLabels as [string, string, string])
      : [...DEFAULT_PRINT_CONFIG.copyLabels],
    customTitles: {
      ...DEFAULT_PRINT_CONFIG.customTitles,
      ...(raw.customTitles || {}),
    },
  };
}

function syncLegacyKeys(cfg: PrintConfig): Record<string, string> {
  const b = (v: boolean) => (v ? '1' : '0');
  return {
    print_default_mode: cfg.defaultMode,
    pos_default_print_mode: cfg.posDefaultPrintMode || 'thermal',
    print_direct_silent: b(cfg.directSilentPrint),
    print_regular_theme: cfg.regularTheme,
    print_paper_size: cfg.paperSize,
    print_accent_color: cfg.accentColor,
    print_bw_mode: b(cfg.blackAndWhiteMode),
    print_show_logo: b(cfg.showLogo),
    print_show_address: b(cfg.showCompanyAddress),
    print_show_gstin: b(cfg.showCompanyGstin),
    print_show_bank_details: b(cfg.showBankDetails),
    print_show_upi_qr: b(cfg.showUpiQr),
    print_show_terms: b(cfg.showTerms),
    print_show_you_saved: b(cfg.showYouSaved),
    print_show_prev_balance: b(cfg.showPreviousBalance),
    print_show_hsn_summary: b(cfg.showHsnSummary),
    thermal_theme: cfg.thermalTheme,
    thermal_page_size: cfg.thermalPageSize,
    thermal_bold_styling: b(cfg.thermalBoldHeaders),
    thermal_auto_cut: b(cfg.thermalAutoCut),
    thermal_open_cash_drawer: b(cfg.thermalOpenCashDrawer),
    thermal_print_upi_qr: b(cfg.thermalShowUpiQr),
    business_upi_id: cfg.upiId || '',
    business_upi_payee_name: cfg.upiPayeeName || '',
  };
}

async function persistConfig(cfg: PrintConfig): Promise<void> {
  try {
    // Strip multi-MB base64 logo/signature data URLs before caching in localStorage/print_config_v2 (avoids QuotaExceededError & DB bloat)
    const lightCfg = { ...cfg, logoDataUrl: '', signatureDataUrl: '' };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lightCfg));
      const legacy = syncLegacyKeys(cfg);
      Object.entries(legacy).forEach(([k, v]) => localStorage.setItem('setting_' + k, v));
    } catch {
      // ignore localStorage quota errors
    }
    if (window.api?.setSetting) {
      await window.api.setSetting('print_config_v2', JSON.stringify(lightCfg));
      // Mirror critical flat keys for cross-module lookup
      await Promise.all([
        window.api.setSetting('business_upi_id', cfg.upiId || ''),
        window.api.setSetting('business_upi_payee_name', cfg.upiPayeeName || ''),
        window.api.setSetting('print_default_mode', cfg.defaultMode),
        window.api.setSetting('pos_default_print_mode', cfg.posDefaultPrintMode || 'thermal'),
        window.api.setSetting('print_direct_silent', cfg.directSilentPrint ? '1' : '0'),
        window.api.setSetting('print_show_you_saved', cfg.showYouSaved ? '1' : '0'),
        window.api.setSetting('print_show_upi_qr', cfg.showUpiQr ? '1' : '0'),
        window.api.setSetting('print_paper_size', cfg.paperSize),
        window.api.setSetting('company_logo_data_url', cfg.logoDataUrl || ''),
        window.api.setSetting('company_signature_data_url', cfg.signatureDataUrl || ''),
      ]);
    }
  } catch (err) {
    console.error('[PrintStore] Persist failed:', err);
  }
}

export const usePrintStore = create<PrintStoreState>((set, get) => ({
  config: (() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY);
      if (cached) return mergeWithDefaults(JSON.parse(cached));
    } catch {
      // ignore invalid cache
    }
    return { ...DEFAULT_PRINT_CONFIG };
  })(),
  printers: [],
  loaded: false,
  saving: false,
  isPrinting: false,
  lastPrintError: null,

  setPrinting: (v) => set({ isPrinting: v }),
  setLastPrintError: (msg) => set({ lastPrintError: msg }),

  loadConfig: async () => {
    try {
      if (window.api?.getSettings) {
        const [all, printConfigRaw, logoRaw, sigRaw] = await Promise.all([
          window.api.getSettings(),
          window.api.getSetting ? window.api.getSetting('print_config_v2') : Promise.resolve(''),
          window.api.getSetting ? window.api.getSetting('company_logo_data_url') : Promise.resolve(''),
          window.api.getSetting ? window.api.getSetting('company_signature_data_url') : Promise.resolve(''),
        ]);
        let merged = { ...DEFAULT_PRINT_CONFIG };
        const rawCfg = printConfigRaw || all?.print_config_v2;
        if (rawCfg) {
          try {
            const parsed = JSON.parse(rawCfg);
            if (!parsed.logoDataUrl && logoRaw) {
              parsed.logoDataUrl = logoRaw;
            }
            if (!parsed.signatureDataUrl && sigRaw) {
              parsed.signatureDataUrl = sigRaw;
            }
            merged = migratePrintConfigToV2(parsed);
            if (Number(parsed.printDefaultsVersion || 0) < 5) {
              void persistConfig(merged);
            }
          } catch {
            // fallback to legacy settings below
          }
        } else if (all) {
          // Migrate legacy print_* keys seamlessly on first load
          const bool = (k: string, d: boolean) => (all[k] === undefined ? d : all[k] === '1' || all[k] === 'true');
          merged = mergeWithDefaults({
            showLogo: bool('print_show_logo', true),
            showCompanyAddress: bool('print_show_address', true),
            showCompanyGstin: bool('print_show_gstin', true),
            showBankDetails: bool('print_show_bank_details', true),
            showUpiQr: bool('print_show_upi_qr', true),
            showTerms: bool('print_show_terms', true),
            paperSize: (all.print_paper_size as any) || 'A4',
            thermalBoldHeaders: bool('thermal_bold_styling', true),
            thermalAutoCut: bool('thermal_auto_cut', true),
            thermalOpenCashDrawer: bool('thermal_open_cash_drawer', false),
            thermalShowUpiQr: bool('thermal_print_upi_qr', true),
            upiId: all.business_upi_id || '',
            upiPayeeName: all.business_upi_payee_name || '',
          });
        }

        // Always respect explicit business_upi_id if set outside print_config_v2
        if (all?.business_upi_id && !merged.upiId) {
          merged.upiId = all.business_upi_id;
        }
        if (all?.business_upi_payee_name && !merged.upiPayeeName) {
          merged.upiPayeeName = all.business_upi_payee_name;
        }
        if (all?.company_signature_data_url !== undefined) {
          merged.signatureDataUrl = all.company_signature_data_url || '';
        }

        // Also check active bank accounts for default UPI ID and bank details if blank
        if (window.api.listBankAccounts) {
          const bankRes = await window.api.listBankAccounts();
          if (bankRes?.success && bankRes.accounts) {
            const upiBank = bankRes.accounts.find((a) => a.upi_id && a.upi_id.trim().length > 0);
            const firstBank = bankRes.accounts.find((a) => a.account_id > 1 || a.bank_name);
            if (!merged.upiId && upiBank?.upi_id) {
              merged.upiId = upiBank.upi_id.trim();
            }
            if (!merged.bankName && firstBank) {
              merged.bankName = firstBank.bank_name || firstBank.account_name || '';
              merged.bankAccountNumber = firstBank.account_number || '';
              merged.bankIfsc = firstBank.ifsc_code || '';
            }
          }
        }

        try {
          const lightCfg = { ...merged, logoDataUrl: '', signatureDataUrl: '' };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(lightCfg));
        } catch {
          // ignore localStorage quota errors
        }
        set({ config: merged, loaded: true });
        return;
      }
      set({ loaded: true });
    } catch (err) {
      console.error('[PrintStore] loadConfig error:', err);
      set({ loaded: true });
    }
  },

  updateConfig: async (partial) => {
    const next = mergeWithDefaults({ ...get().config, ...partial });
    set({ config: next, saving: true });
    await persistConfig(next);
    set({ saving: false });
  },

  updateCustomTitle: async (key, value) => {
    const current = get().config;
    const next: PrintConfig = {
      ...current,
      customTitles: {
        ...current.customTitles,
        [key]: value,
      },
    };
    set({ config: next, saving: true });
    await persistConfig(next);
    set({ saving: false });
  },

  resetConfig: async () => {
    const next = { ...DEFAULT_PRINT_CONFIG };
    set({ config: next, saving: true });
    await persistConfig(next);
    set({ saving: false });
  },

  loadPrinters: async () => {
    try {
      const apiAny = window.api as any;
      const fn = typeof apiAny?.getPrinters === 'function' ? apiAny.getPrinters : apiAny?.listPrinters;
      if (typeof fn === 'function') {
        const res = await fn();
        if (res?.success && Array.isArray(res.printers)) {
          set({ printers: res.printers });
        }
      }
    } catch (err) {
      console.error('[PrintStore] loadPrinters failed:', err);
    }
  },

  setBusinessUpi: async (upiId: string, payeeName?: string) => {
    const trimmed = upiId.trim();
    await get().updateConfig({
      upiId: trimmed,
      ...(payeeName !== undefined ? { upiPayeeName: payeeName.trim() } : {}),
    });
  },
}));
