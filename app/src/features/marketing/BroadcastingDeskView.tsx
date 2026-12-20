import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  Mail,
  Megaphone,
  Pause,
  Phone,
  Play,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { Button } from '../../components/ui/button';
import { AutoWhatsAppToggleBar } from '../../components/common/AutoWhatsAppToggleBar';
import { usePartyStore } from '../../store/party.store';
import { useMarketingSharedStore } from '../../store/marketing.store';
import { useQrLightboxStore } from '../../store/qr-lightbox.store';
import { useUIStore } from '../../store/ui.store';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import {
  InvoiceDispatchRow,
  MarketingCampaignRecord,
  PaymentReceiptDispatchRow,
  WhatsAppBulkProgressEvent,
  WhatsAppMediaPayload,
} from '../../types/marketing';
import { renderTemplateVariables } from './poster-presets';
import { getActiveCurrencySymbol, getBaseCurrencyMeta } from '../../utils/currency';
import { useAppSettingsStore } from '../../store/settings.store';
import { renderTxnMessageTemplate } from '../../utils/messaging';
import {
  buildInvoiceAttachmentHtml,
  buildPaymentReceiptAttachmentHtml,
} from './whatsapp-doc-pdf';
import {
  MarketingPageHeader,
  ScopedHistoryLogsPanel,
  useBusinessBranding,
  useMarketingToast,
  useWhatsAppLiveStatus,
} from './marketing-shared';

type BroadcastTab = 'bulk' | 'reminders' | 'documents' | 'logs';
type RecipientFilterMode = 'all' | 'customers' | 'suppliers' | 'with_phone' | 'receivables';
type DocumentFilterKind = 'invoices' | 'estimates' | 'payments';
type DocumentPaymentFilter = 'ALL' | 'PAID' | 'DUE' | 'WITH_PHONE' | 'MISSING_PHONE' | 'WITH_EMAIL';

interface EmailComposeTarget {
  kind: 'reminder' | 'invoice' | 'payment';
  partyId: number | null;
  partyName: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  mailtoFallbackUrl: string;
  invoiceRow?: InvoiceDispatchRow;
  paymentRow?: PaymentReceiptDispatchRow;
}

interface CustomRecipientRow {
  tempId: string;
  name: string;
  phone: string;
}

const DOC_PAGE_SIZE = 20;

export interface BroadcastingDeskViewProps {
  initialTab?: BroadcastTab;
}

const BROADCAST_TAB_TO_ROUTE: Record<
  BroadcastTab,
  'marketing-broadcast' | 'marketing-reminders' | 'marketing-invoices' | 'marketing-logs'
> = {
  bulk: 'marketing-broadcast',
  reminders: 'marketing-reminders',
  documents: 'marketing-invoices',
  logs: 'marketing-logs',
};

export const BroadcastingDeskView: React.FC<BroadcastingDeskViewProps> = ({ initialTab = 'bulk' }) => {
  const initialSnap = useMemo(() => getInitialRouteSnapshot(), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [activeTab, setActiveTab] = useState<BroadcastTab>(() => {
    const t = initialSnap?.subTab;
    return t === 'bulk' || t === 'reminders' || t === 'documents' || t === 'logs' ? t : initialTab;
  });
  const { setCurrentRoute } = useUIStore();
  const prevInitialTabRef = useRef<BroadcastTab>(initialTab);

  useEffect(() => {
    if (prevInitialTabRef.current !== initialTab) {
      prevInitialTabRef.current = initialTab;
      setActiveTab(initialTab);
    }
  }, [initialTab]);
  const waState = useWhatsAppLiveStatus();
  const { toast, showToast } = useMarketingToast();
  const branding = useBusinessBranding();
  const { parties, loadParties } = usePartyStore();

  const activePosterPngDataUrl = useMarketingSharedStore((s) => s.activePosterPngDataUrl);
  const activePosterCaption = useMarketingSharedStore((s) => s.activePosterCaption);

  // =========================================================================
  // Tab 3A: Custom & Bulk Message Broadcaster
  // =========================================================================
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const [recipientFilter, setRecipientFilter] = useState<RecipientFilterMode>(() => {
    const rf = initialSnapFilters?.recipientFilter;
    return rf === 'with_phone' || rf === 'with_dues' || rf === 'all' ? rf : 'with_phone';
  });
  const [partySearch, setPartySearch] = useState(
    () => (typeof initialSnapFilters?.partySearch === 'string' ? initialSnapFilters.partySearch : '')
  );
  const [selectedPartyIds, setSelectedPartyIds] = useState<number[]>([]);
  const [customRecipients, setCustomRecipients] = useState<CustomRecipientRow[]>([]);
  const [newCustomName, setNewCustomName] = useState('');
  const [newCustomPhone, setNewCustomPhone] = useState('');
  const [campaignTitle, setCampaignTitle] = useState('Promotional WhatsApp Broadcast');
  const [messageTemplate, setMessageTemplate] = useState(
    'Hello {{party_name}},\n\nSpecial update from *{{company_name}}*! Reply or call {{phone}} to place an order.'
  );
  const [attachedMedia, setAttachedMedia] = useState<WhatsAppMediaPayload | null>(null);
  const [attachedPreviewUrl, setAttachedPreviewUrl] = useState<string | null>(null);
  const [bulkProgress, setBulkProgress] = useState<WhatsAppBulkProgressEvent | null>(null);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);

  // =========================================================================
  // Tab 3B & 3C: Receivables & Dispatch Documents
  // =========================================================================
  const [docKind, setDocKind] = useState<DocumentFilterKind>(() => {
    const dk = initialSnapFilters?.docKind;
    return dk === 'estimates' || dk === 'receipts' ? dk : 'invoices';
  });
  const [docPayFilter, setDocPayFilter] = useState<DocumentPaymentFilter>(() => {
    const dpf = initialSnapFilters?.docPayFilter;
    return dpf === 'UNPAID_PARTIAL' || dpf === 'PAID' ? dpf : 'ALL';
  });
  const [docSearch, setDocSearch] = useState(
    () => (typeof initialSnapFilters?.docSearch === 'string' ? initialSnapFilters.docSearch : '')
  );
  const [docPage, setDocPage] = useState(
    () => (typeof initialSnapFilters?.docPage === 'number' && initialSnapFilters.docPage >= 1 ? initialSnapFilters.docPage : 1)
  );

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    subTab: activeTab,
    filters: { recipientFilter, partySearch, docKind, docPayFilter, docSearch, docPage },
    onRestore: (snap) => {
      if (snap.subTab === 'bulk' || snap.subTab === 'reminders' || snap.subTab === 'documents' || snap.subTab === 'logs') {
        setActiveTab(snap.subTab);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (f.recipientFilter) setRecipientFilter(f.recipientFilter as RecipientFilterMode);
      if (typeof f.partySearch === 'string') setPartySearch(f.partySearch);
      if (f.docKind) setDocKind(f.docKind as DocumentFilterKind);
      if (f.docPayFilter) setDocPayFilter(f.docPayFilter as DocumentPaymentFilter);
      if (typeof f.docSearch === 'string') setDocSearch(f.docSearch);
      if (typeof f.docPage === 'number' && f.docPage >= 1) setDocPage(f.docPage);
    },
  });
  const [selectedDocIds, setSelectedDocIds] = useState<number[]>([]);
  const [sentDocIds, setSentDocIds] = useState<Record<number, boolean>>({});
  const [dispatchInvoices, setDispatchInvoices] = useState<InvoiceDispatchRow[]>([]);
  const [dispatchPayments, setDispatchPayments] = useState<PaymentReceiptDispatchRow[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [selectedDebtorIds, setSelectedDebtorIds] = useState<number[]>([]);
  const [phoneOverrideMap, setPhoneOverrideMap] = useState<Record<number, string>>({});
  const [sentEmailDocIds, setSentEmailDocIds] = useState<Record<number, boolean>>({});
  const [emailModal, setEmailModal] = useState<EmailComposeTarget | null>(null);
  const [sendingEmailBusy, setSendingEmailBusy] = useState(false);
  const [bulkPdfBusy, setBulkPdfBusy] = useState(false);

  useOverlayFocusRestore(Boolean(emailModal), captureForOverlay, restoreAfterOverlay);
  useEscapeKeyDismiss(Boolean(emailModal), () => setEmailModal(null));

  // =========================================================================
  // Tab 3D: Campaigns Summary
  // =========================================================================
  const [campaigns, setCampaigns] = useState<MarketingCampaignRecord[]>([]);

  const loadDispatchData = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const [invRows, estRows, payRows, campRows] = await Promise.all([
        window.api.listMarketingDispatchInvoices({ txnTypes: [1, 101], limit: 250 }),
        window.api.listMarketingDispatchInvoices({ txnTypes: [27], limit: 200 }),
        window.api.listMarketingDispatchPayments({ limit: 250 }),
        window.api.listMarketingCampaigns(50),
      ]);
      const combined = [
        ...(Array.isArray(invRows) ? invRows : []),
        ...(Array.isArray(estRows) ? estRows : []),
      ];
      setDispatchInvoices(combined);
      setDispatchPayments(Array.isArray(payRows) ? payRows : []);
      setCampaigns(Array.isArray(campRows) ? campRows : []);
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    void loadParties();
    void loadDispatchData();
    const unsub = window.api.onWhatsAppBulkProgress((prog) => {
      setBulkProgress(prog);
      if (prog.status === 'COMPLETED' || prog.status === 'CANCELLED') {
        void loadDispatchData();
      }
    });
    return () => unsub();
  }, [loadParties, loadDispatchData]);

  // Preload active poster from shared store on first mount if available & nothing attached yet
  useEffect(() => {
    if (activePosterPngDataUrl && !attachedMedia) {
      setAttachedMedia({
        base64Data: activePosterPngDataUrl,
        mimeType: 'image/png',
        filename: 'poster-studio-design.png',
      });
      setAttachedPreviewUrl(activePosterPngDataUrl);
      if (activePosterCaption) setMessageTemplate(activePosterCaption);
    }
  }, [activePosterPngDataUrl, activePosterCaption, attachedMedia]);

  // Reset pagination/selection when switching doc kind or filter
  useEffect(() => {
    setDocPage(1);
    setSelectedDocIds([]);
  }, [docKind, docPayFilter, docSearch]);

  const filteredParties = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    return parties.filter((p) => {
      if (recipientFilter === 'customers' && p.name_type !== 1 && p.name_type !== 3) return false;
      if (recipientFilter === 'suppliers' && p.name_type !== 2 && p.name_type !== 3) return false;
      if (recipientFilter === 'with_phone' && !String(p.phone_number || '').trim()) return false;
      if (recipientFilter === 'receivables' && Number(p.amount || 0) <= 0.01) return false;
      if (!q) return true;
      return (
        String(p.full_name || '')
          .toLowerCase()
          .includes(q) || String(p.phone_number || '').includes(q)
      );
    });
  }, [parties, recipientFilter, partySearch]);

  const debtorsList = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    return parties
      .filter((p) => Number(p.amount || 0) > 0.01)
      .filter(
        (p) =>
          !q ||
          String(p.full_name || '')
            .toLowerCase()
            .includes(q) ||
          String(p.phone_number || '').includes(q)
      )
      .sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0));
  }, [parties, docSearch]);

  const visibleDocuments = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (docKind === 'payments') {
      return dispatchPayments.filter((r) => {
        const effPhone = (phoneOverrideMap[r.txn_id] ?? r.party_phone).replace(/\D/g, '');
        if (docPayFilter === 'WITH_PHONE' && effPhone.length < 10) return false;
        if (docPayFilter === 'MISSING_PHONE' && effPhone.length >= 10) return false;
        if (!q) return true;
        return (
          r.txn_ref_number_char.toLowerCase().includes(q) ||
          r.party_name.toLowerCase().includes(q) ||
          effPhone.includes(q)
        );
      });
    }
    const targetTypes = docKind === 'estimates' ? [27] : [1, 101];
    return dispatchInvoices
      .filter((r) => targetTypes.includes(Number(r.txn_type)))
      .filter((r) => {
        const effPhone = (phoneOverrideMap[r.txn_id] ?? r.party_phone).replace(/\D/g, '');
        const hasEmail = Boolean(String(r.party_email || '').trim());
        const isPaid = r.txn_status === 3 || r.txn_balance_amount <= 0.01;
        if (docPayFilter === 'PAID' && !isPaid) return false;
        if (docPayFilter === 'DUE' && isPaid) return false;
        if (docPayFilter === 'WITH_PHONE' && effPhone.length < 10) return false;
        if (docPayFilter === 'MISSING_PHONE' && effPhone.length >= 10) return false;
        if (docPayFilter === 'WITH_EMAIL' && !hasEmail) return false;
        if (!q) return true;
        return (
          r.txn_ref_number_char.toLowerCase().includes(q) ||
          r.party_name.toLowerCase().includes(q) ||
          effPhone.includes(q) ||
          String(r.party_email || '').toLowerCase().includes(q)
        );
      });
  }, [dispatchInvoices, dispatchPayments, docKind, docPayFilter, docSearch, phoneOverrideMap]);

  const totalDocPages = Math.max(1, Math.ceil(visibleDocuments.length / DOC_PAGE_SIZE));
  const paginatedDocuments = useMemo(() => {
    const start = (docPage - 1) * DOC_PAGE_SIZE;
    return visibleDocuments.slice(start, start + DOC_PAGE_SIZE);
  }, [visibleDocuments, docPage]);

  const renderForRecipient = useCallback(
    (name: string, balance = 0) =>
      renderTemplateVariables(messageTemplate, {
        partyName: name,
        companyName: branding.businessName,
        phone: branding.businessPhone,
        balanceDue: balance,
        offerHeadline: campaignTitle,
        couponCode: '',
      }),
    [messageTemplate, branding.businessName, branding.businessPhone, campaignTitle]
  );

  const handlePullActivePoster = () => {
    if (!activePosterPngDataUrl) {
      showToast(
        'info',
        'Design or preview a poster on the Poster Studio page first, then pull it here.'
      );
      return;
    }
    setAttachedMedia({
      base64Data: activePosterPngDataUrl,
      mimeType: 'image/png',
      filename: 'poster-studio.png',
    });
    setAttachedPreviewUrl(activePosterPngDataUrl);
    if (activePosterCaption) setMessageTemplate(activePosterCaption);
    showToast('success', 'Pulled latest poster & caption from Poster Studio!');
  };

  const handleAttachUpiQr = async () => {
    const upi = branding.effectiveUpi.upiId;
    if (!upi) {
      showToast('error', 'Configure a Business UPI ID under Cash & Bank -> Business UPI ID first.');
      return;
    }
    const uri = `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(
      branding.businessName
    )}&cu=INR`;
    const qrUrl = await QRCode.toDataURL(uri, {
      width: 480,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    setAttachedMedia({
      base64Data: qrUrl,
      mimeType: 'image/png',
      filename: `upi-qr-${upi}.png`,
    });
    setAttachedPreviewUrl(qrUrl);
    showToast('success', `Attached Business UPI QR (${upi})`);
  };

  const handleUploadAttachment = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const mime = file.type || 'application/octet-stream';
        setAttachedMedia({
          base64Data: reader.result,
          mimeType: mime,
          filename: file.name,
        });
        setAttachedPreviewUrl(mime.startsWith('image/') ? reader.result : null);
        showToast('success', `Attached ${file.name}`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddCustomPhone = () => {
    const digits = newCustomPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      showToast('error', 'Enter a valid 10+ digit WhatsApp number.');
      return;
    }
    setCustomRecipients((prev) => [
      ...prev,
      {
        tempId: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: newCustomName.trim() || `Customer (${digits.slice(-4)})`,
        phone: newCustomPhone.trim(),
      },
    ]);
    setNewCustomName('');
    setNewCustomPhone('');
  };

  const handleSendSingleBroadcaster = async (
    partyId: number | null,
    name: string,
    phone: string,
    balance = 0
  ) => {
    if (!phone || phone.replace(/\D/g, '').length < 10) {
      showToast('error', `Invalid phone number for ${name}`);
      return;
    }
    setRowBusyId(`single-${partyId || phone}`);
    try {
      const rendered = renderForRecipient(name, balance);
      if (waState.status === 'CONNECTED') {
        const res = await window.api.sendWhatsAppMessage({
          partyId,
          partyName: name,
          phoneNumber: phone,
          message: rendered,
          messageType: attachedMedia ? 'PROMO_POSTER' : 'CUSTOM_BROADCAST',
          refNumber: campaignTitle.slice(0, 30),
          media: attachedMedia,
        });
        showToast(
          res.success ? 'success' : 'error',
          res.success ? `Sent to ${name}` : res.error || 'Send failed'
        );
      } else {
        const res = await window.api.openWhatsAppFallback({
          partyId,
          partyName: name,
          phoneNumber: phone,
          message: rendered,
          messageType: 'CUSTOM_BROADCAST',
        });
        showToast(
          res.success ? 'info' : 'error',
          res.success ? `Opened wa.me for ${name}` : res.error || 'Invalid phone'
        );
      }
    } finally {
      setRowBusyId(null);
    }
  };

  const handleStartBulkCampaign = async () => {
    if (waState.status !== 'CONNECTED') {
      showToast('error', 'Pair WhatsApp on WhatsApp Connect before launching bulk queues.');
      return;
    }

    const partyRecips = parties
      .filter((p) => selectedPartyIds.includes(Number(p.name_id)))
      .map((p) => ({
        partyId: Number(p.name_id || 0),
        partyName: p.full_name,
        phoneNumber: p.phone_number || '',
        balance: Number(p.amount || 0),
        renderedMessage: renderForRecipient(p.full_name, Number(p.amount || 0)),
      }));

    const customRecips = customRecipients.map((c) => ({
      partyId: null,
      partyName: c.name,
      phoneNumber: c.phone,
      balance: 0,
      renderedMessage: renderForRecipient(c.name, 0),
    }));

    const combined = [...partyRecips, ...customRecips];
    if (combined.length === 0) {
      showToast('error', 'Select at least 1 party or add a custom phone number.');
      return;
    }

    const res = await window.api.sendWhatsAppBulk({
      campaignTitle: campaignTitle.trim() || 'WhatsApp Broadcast',
      category: attachedMedia ? 'PROMO_POSTER' : 'CUSTOM_BROADCAST',
      messageType: attachedMedia ? 'PROMO_POSTER' : 'CUSTOM_BROADCAST',
      messageTemplate,
      recipients: combined,
      media: attachedMedia,
    });

    if (res.success) {
      showToast(
        'success',
        `Started bulk queue for ${combined.length} recipients with human anti-ban pacing.`
      );
    } else {
      showToast('error', res.error || 'Could not launch campaign.');
    }
  };

  // =========================================================================
  // Payment Reminder Dispatch (+ Prefilled UPI QR)
  // =========================================================================
  const handleSendPaymentReminder = async (party: any, viaFallback = false) => {
    const phone = party.phone_number || '';
    const due = Number(party.amount || 0);
    if (!phone || phone.replace(/\D/g, '').length < 10) {
      showToast('error', `${party.full_name} has no valid phone number saved.`);
      return;
    }

    const upiId = branding.effectiveUpi.upiId;
    const msg = `Dear *${party.full_name}*,\n\nGentle payment reminder from *${branding.businessName}*.\nOutstanding Receivable Balance: *${getActiveCurrencySymbol()}${due.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}*\n${
      upiId
        ? `\nPay effortlessly via UPI ID: *${upiId}* (or scan the attached exact-amount QR code).`
        : ''
    }\nFor billing queries, call ${branding.businessPhone || 'us'}. Thank you!`;

    setRowBusyId(`rem-${party.name_id}`);
    try {
      if (viaFallback || waState.status !== 'CONNECTED') {
        const res = await window.api.openWhatsAppFallback({
          partyId: party.name_id,
          partyName: party.full_name,
          phoneNumber: phone,
          message: msg,
          messageType: 'PAYMENT_REMINDER',
          refNumber: `DUE-${due.toFixed(0)}`,
        });
        showToast(
          res.success ? 'info' : 'error',
          res.success ? `Opened wa.me payment reminder for ${party.full_name}` : res.error || 'Error'
        );
        return;
      }

      let media: WhatsAppMediaPayload | null = null;
      if (upiId) {
        const uri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(
          branding.businessName
        )}&am=${due.toFixed(2)}&tn=${encodeURIComponent(
          `Payment ${party.full_name.slice(0, 20)}`
        )}&cu=INR`;
        const qrDataUrl = await QRCode.toDataURL(uri, { width: 420, margin: 2 });
        media = {
          base64Data: qrDataUrl,
          mimeType: 'image/png',
          filename: `pay-upi-${due.toFixed(0)}.png`,
        };
      }

      const res = await window.api.sendWhatsAppMessage({
        partyId: party.name_id,
        partyName: party.full_name,
        phoneNumber: phone,
        message: msg,
        messageType: 'PAYMENT_REMINDER',
        refNumber: `DUE-${due.toFixed(0)}`,
        media,
      });
      showToast(
        res.success ? 'success' : 'error',
        res.success
          ? `Sent reminder${media ? ' + UPI QR' : ''} to ${party.full_name}`
          : res.error || 'Send failed'
      );
    } catch (err: any) {
      showToast('error', err?.message || 'WhatsApp reminder dispatch failed.');
    } finally {
      setRowBusyId(null);
    }
  };

  const handleBulkRemindDebtors = async () => {
    const targets = debtorsList.filter(
      (d) =>
        (selectedDebtorIds.length === 0 || selectedDebtorIds.includes(Number(d.name_id))) &&
        String(d.phone_number || '').replace(/\D/g, '').length >= 10
    );
    if (targets.length === 0) {
      showToast('error', 'No selected debtors have valid 10-digit WhatsApp numbers.');
      return;
    }
    if (waState.status !== 'CONNECTED') {
      showToast('error', 'Connect WhatsApp via QR first for automated bulk payment reminders.');
      return;
    }

    const upiId = branding.effectiveUpi.upiId;
    const res = await window.api.sendWhatsAppBulk({
      campaignTitle: 'Receivable Payment Reminders',
      category: 'PAYMENT_REMINDER',
      messageType: 'PAYMENT_REMINDER',
      messageTemplate:
        `Reminder: ${getActiveCurrencySymbol()}{{balance_due}} receivable balance at {{company_name}}.`,
      recipients: targets.map((p) => {
        const due = Number(p.amount || 0);
        return {
          partyId: p.name_id,
          partyName: p.full_name,
          phoneNumber: p.phone_number || '',
          balance: due,
          renderedMessage: useAppSettingsStore.getState().settings.msg_tpl_reminder?.trim()
            ? renderTxnMessageTemplate('msg_tpl_reminder', {
                partyName: p.full_name,
                balanceDue: due,
                upiId,
                companyName: branding.businessName,
              })
            : `Dear *${p.full_name}*,\n\nFriendly payment reminder from *${branding.businessName}*.\nPending Receivable: *${getActiveCurrencySymbol()}${due.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}*\n${
                upiId ? `Pay via UPI: *${upiId}*\n` : ''
              }Thank you for your business!`,
          refNumber: `DUE-${due.toFixed(0)}`,
        };
      }),
    });

    if (res.success) {
      showToast(
        'success',
        `Queued ${targets.length} automated payment reminders with anti-ban spacing.`
      );
      setActiveTab('bulk');
    } else {
      showToast('error', res.error || 'Could not queue reminders.');
    }
  };

  // =========================================================================
  // Dispatch Invoice / Estimate / Payment Receipt PDF
  // =========================================================================
  const handleSendInvoicePdf = async (
    row: InvoiceDispatchRow,
    viaFallback = false,
    silent = false
  ): Promise<boolean> => {
    const targetPhone = phoneOverrideMap[row.txn_id] ?? row.party_phone;
    if (!targetPhone || targetPhone.replace(/\D/g, '').length < 10) {
      if (!silent) showToast('error', `Enter a 10-digit WhatsApp phone for ${row.txn_ref_number_char}.`);
      return false;
    }

    const docLabel =
      Number(row.txn_type) === 27
        ? 'Estimate / Quotation'
        : Number(row.txn_type) === 101
          ? 'POS Bill'
          : 'Tax Invoice';

    const tplKey = Number(row.txn_type) === 27 ? 'msg_tpl_estimate' : 'msg_tpl_sale';
    const customTpl = useAppSettingsStore.getState().settings[tplKey]?.trim();
    const caption = customTpl
      ? renderTxnMessageTemplate(tplKey, {
          partyName: row.party_name,
          invoiceNo: row.txn_ref_number_char,
          date: row.txn_date,
          amount: row.txn_total_amount,
          balanceDue: row.txn_balance_amount,
          companyName: branding.businessName,
        })
      : `Hello *${row.party_name}*,\n\nPlease find attached *${docLabel} ${row.txn_ref_number_char}* dated ${row.txn_date} from *${branding.businessName}*.\nTotal Amount: *${getActiveCurrencySymbol()}${row.txn_total_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}*${
          row.txn_balance_amount > 0.01
            ? `\nBalance Due: ${getActiveCurrencySymbol()}${row.txn_balance_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`
            : '\nStatus: Paid ✓'
        }\n\nThank you for your business!`;

    setRowBusyId(`inv-${row.txn_id}`);
    try {
      if (viaFallback || waState.status !== 'CONNECTED') {
        const res = await window.api.openWhatsAppFallback({
          partyId: row.party_id,
          partyName: row.party_name,
          phoneNumber: targetPhone,
          message: caption,
          messageType: 'INVOICE_PDF',
          refNumber: row.txn_ref_number_char,
        });
        if (!silent) {
          showToast(
            res.success ? 'info' : 'error',
            res.success ? `Opened wa.me for ${row.txn_ref_number_char}` : res.error || 'Error'
          );
        }
        return Boolean(res.success);
      }

      const fullTxnRes = await window.api.getSalesTransaction(row.txn_id);
      const html = await buildInvoiceAttachmentHtml({
        transaction: fullTxnRes || row,
        companyName: branding.businessName,
        companyPhone: branding.businessPhone,
        companyGstin: branding.businessGstin,
        companyAddress: branding.businessAddress,
        companyState: branding.businessState,
        upiId: branding.effectiveUpi.upiId,
        logoDataUrl: branding.logoDataUrl,
      });

      const res = await window.api.sendWhatsAppInvoicePdf({
        htmlContent: html,
        fileName: row.txn_ref_number_char,
        partyId: row.party_id,
        partyName: row.party_name,
        phoneNumber: targetPhone,
        message: caption,
        refNumber: row.txn_ref_number_char,
        messageType: 'INVOICE_PDF',
      });
      if (res.success) {
        setSentDocIds((prev) => ({ ...prev, [row.txn_id]: true }));
      }
      if (!silent) {
        showToast(
          res.success ? 'success' : 'error',
          res.success
            ? `Sent ${row.txn_ref_number_char}.pdf to ${row.party_name}!`
            : res.error || 'PDF dispatch failed.'
        );
      }
      return Boolean(res.success);
    } catch (err: any) {
      if (!silent) showToast('error', err?.message || 'WhatsApp PDF dispatch failed.');
      return false;
    } finally {
      setRowBusyId(null);
    }
  };

  const handleSendPaymentReceiptPdf = async (
    row: PaymentReceiptDispatchRow,
    viaFallback = false,
    silent = false
  ): Promise<boolean> => {
    const targetPhone = phoneOverrideMap[row.txn_id] ?? row.party_phone;
    if (!targetPhone || targetPhone.replace(/\D/g, '').length < 10) {
      if (!silent) showToast('error', `Enter a 10-digit phone number for ${row.txn_ref_number_char}.`);
      return false;
    }

    const voucherLabel = row.txn_type === 3 ? 'Payment Receipt' : 'Payment Advice';
    const caption = `Dear *${row.party_name}*,\n\n*${voucherLabel} (${row.txn_ref_number_char})* from *${branding.businessName}*.\nDate: ${row.txn_date}\nAmount: *${getActiveCurrencySymbol()}${row.total_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}* (${row.payment_mode})\n\nThank you!`;

    setRowBusyId(`pay-${row.txn_id}`);
    try {
      if (viaFallback || waState.status !== 'CONNECTED') {
        const res = await window.api.openWhatsAppFallback({
          partyId: row.party_id,
          partyName: row.party_name,
          phoneNumber: targetPhone,
          message: caption,
          messageType: 'PAYMENT_RECEIPT',
          refNumber: row.txn_ref_number_char,
        });
        if (!silent) {
          showToast(
            res.success ? 'info' : 'error',
            res.success ? `Opened wa.me for ${row.txn_ref_number_char}` : res.error || 'Error'
          );
        }
        return Boolean(res.success);
      }

      const html = await buildPaymentReceiptAttachmentHtml({
        payment: row,
        companyName: branding.businessName,
        companyPhone: branding.businessPhone,
        companyGstin: branding.businessGstin,
        companyAddress: branding.businessAddress,
      });

      const res = await window.api.sendWhatsAppInvoicePdf({
        htmlContent: html,
        fileName: row.txn_ref_number_char,
        partyId: row.party_id,
        partyName: row.party_name,
        phoneNumber: targetPhone,
        message: caption,
        refNumber: row.txn_ref_number_char,
        messageType: 'PAYMENT_RECEIPT',
      });
      if (res.success) {
        setSentDocIds((prev) => ({ ...prev, [row.txn_id]: true }));
      }
      if (!silent) {
        showToast(
          res.success ? 'success' : 'error',
          res.success
            ? `Sent ${row.txn_ref_number_char}.pdf to ${row.party_name}`
            : res.error || 'Receipt PDF failed.'
        );
      }
      return Boolean(res.success);
    } catch (err: any) {
      if (!silent) showToast('error', err?.message || 'Receipt PDF dispatch failed.');
      return false;
    } finally {
      setRowBusyId(null);
    }
  };

  const handleBulkSendSelectedDocs = async () => {
    if (waState.status !== 'CONNECTED') {
      showToast('error', 'Pair WhatsApp on WhatsApp Connect before bulk PDF dispatch.');
      return;
    }
    const chosen = visibleDocuments.filter((d) => selectedDocIds.includes(d.txn_id));
    if (chosen.length === 0) return;

    setBulkPdfBusy(true);
    let sent = 0;
    let skipped = 0;
    try {
      for (const item of chosen) {
        const ok =
          docKind === 'payments'
            ? await handleSendPaymentReceiptPdf(item as PaymentReceiptDispatchRow, false, true)
            : await handleSendInvoicePdf(item as InvoiceDispatchRow, false, true);
        if (ok) sent++;
        else skipped++;
      }
      showToast(
        sent > 0 ? 'success' : 'error',
        `Bulk PDF Dispatch complete: ${sent} sent, ${skipped} skipped (missing phone).`
      );
      setSelectedDocIds([]);
    } finally {
      setBulkPdfBusy(false);
    }
  };

  const totalSelectedCount = selectedPartyIds.length + customRecipients.length;
  const firstPreviewName =
    parties.find((p) => selectedPartyIds.includes(Number(p.name_id)))?.full_name ||
    customRecipients[0]?.name ||
    filteredParties[0]?.full_name ||
    'Sample Customer';
  const firstPreviewBalance =
    Number(
      parties.find((p) => selectedPartyIds.includes(Number(p.name_id)))?.amount ??
        filteredParties[0]?.amount ??
        0
    ) || 0;

  const openReminderEmailModal = (party: any) => {
    const due = Math.max(0, Number(party.amount || 0));
    const upiId = branding.effectiveUpi.upiId;
    const subject = `Payment Reminder: ${getActiveCurrencySymbol()}${due.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} pending — ${branding.businessName}`;
    const bodyText = `Dear ${party.full_name},\n\nThis is a polite payment reminder from ${branding.businessName}.\n\nOutstanding Receivable Balance: ${getActiveCurrencySymbol()}${due.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}\n${
      upiId ? `Pay quickly via UPI ID: ${upiId}\n` : ''
    }${branding.businessPhone ? `Contact Phone: ${branding.businessPhone}\n` : ''}\nPlease ignore this message if payment has already been made.\n\nWarm regards,\n${branding.businessName}`;
    const toEmail = String(party.email || '').trim();
    const mailtoFallbackUrl = `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyText)}`;
    setEmailModal({
      kind: 'reminder',
      partyId: Number(party.name_id) || null,
      partyName: String(party.full_name || 'Customer'),
      toEmail,
      subject,
      bodyText,
      mailtoFallbackUrl,
    });
  };

  const openDocumentEmailModal = (
    kind: 'invoice' | 'payment',
    row: InvoiceDispatchRow | PaymentReceiptDispatchRow
  ) => {
    const toEmail = String(row.party_email || '').trim();
    if (kind === 'payment') {
      const pay = row as PaymentReceiptDispatchRow;
      const voucherLabel = pay.txn_type === 3 ? 'Payment Receipt' : 'Payment Advice';
      const subject = `${voucherLabel} ${pay.txn_ref_number_char} — ${branding.businessName}`;
      const bodyText = `Dear ${pay.party_name},\n\nPlease find your ${voucherLabel} (${pay.txn_ref_number_char}) dated ${pay.txn_date} from ${branding.businessName}.\nAmount: ${getActiveCurrencySymbol()}${pay.total_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} (${pay.payment_mode})\n\nThank you!`;
      setEmailModal({
        kind: 'payment',
        partyId: pay.party_id,
        partyName: pay.party_name,
        toEmail,
        subject,
        bodyText,
        mailtoFallbackUrl: `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyText)}`,
        paymentRow: pay,
      });
    } else {
      const inv = row as InvoiceDispatchRow;
      const docLabel =
        Number(inv.txn_type) === 27
          ? 'Estimate / Quotation'
          : Number(inv.txn_type) === 101
            ? 'POS Bill'
            : 'Tax Invoice';
      const subject = `${docLabel} ${inv.txn_ref_number_char} — ${branding.businessName}`;
      const bodyText = `Dear ${inv.party_name},\n\nPlease find attached ${docLabel} ${inv.txn_ref_number_char} dated ${inv.txn_date} from ${branding.businessName}.\nTotal Amount: ${getActiveCurrencySymbol()}${inv.txn_total_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}\n${
        inv.txn_balance_amount > 0.01
          ? `Balance Due: ${getActiveCurrencySymbol()}${inv.txn_balance_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}\n`
          : 'Status: Paid ✓\n'
      }\nThank you for your business!`;
      setEmailModal({
        kind: 'invoice',
        partyId: inv.party_id,
        partyName: inv.party_name,
        toEmail,
        subject,
        bodyText,
        mailtoFallbackUrl: `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyText)}`,
        invoiceRow: inv,
      });
    }
  };

  const handleDispatchModalEmail = async () => {
    if (!emailModal) return;
    const recipient = emailModal.toEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      showToast('error', 'Enter a valid recipient email address.');
      return;
    }

    setSendingEmailBusy(true);
    try {
      if (emailModal.kind === 'reminder') {
        const res = await window.api.sendEmail({
          to: recipient,
          subject: emailModal.subject,
          text: emailModal.bodyText,
          fromName: branding.businessName,
        });
        if (res.success) {
          showToast(
            'success',
            `Payment reminder emailed to ${recipient}${res.provider ? ` via ${res.provider.toUpperCase()}` : ''}!`
          );
          setEmailModal(null);
        } else {
          showToast('error', res.error || 'Email send failed — configure Gmail/SMTP or click Open Mail App.');
        }
      } else if (emailModal.kind === 'payment' && emailModal.paymentRow) {
        const pay = emailModal.paymentRow;
        const html = await buildPaymentReceiptAttachmentHtml({
          payment: pay,
          companyName: branding.businessName,
          companyPhone: branding.businessPhone,
          companyGstin: branding.businessGstin,
          companyAddress: branding.businessAddress,
        });
        const res = await window.api.sendInvoiceEmail({
          toEmail: recipient,
          customerName: pay.party_name,
          partyId: pay.party_id,
          saveEmailToParty: true,
          invoiceNumber: pay.txn_ref_number_char,
          docLabel: pay.txn_type === 3 ? 'Payment Receipt' : 'Payment Advice',
          companyName: branding.businessName,
          invoiceDate: pay.txn_date,
          totalAmount: pay.total_amount,
          balanceDue: 0,
          htmlContent: html,
          pdfFileName: `${pay.txn_ref_number_char}.pdf`,
          customSubject: emailModal.subject,
          customMessage: emailModal.bodyText,
        });
        if (res.success) {
          setSentEmailDocIds((prev) => ({ ...prev, [pay.txn_id]: true }));
          showToast('success', `Emailed ${pay.txn_ref_number_char}.pdf to ${recipient}!`);
          setEmailModal(null);
        } else {
          showToast('error', res.error || 'Email dispatch failed — use Open Mail App or link Gmail in Sync & Accounts.');
        }
      } else if (emailModal.kind === 'invoice' && emailModal.invoiceRow) {
        const inv = emailModal.invoiceRow;
        const fullTxnRes = await window.api.getSalesTransaction(inv.txn_id);
        const html = await buildInvoiceAttachmentHtml({
          transaction: fullTxnRes || inv,
          companyName: branding.businessName,
          companyPhone: branding.businessPhone,
          companyGstin: branding.businessGstin,
          companyAddress: branding.businessAddress,
          companyState: branding.businessState,
          upiId: branding.effectiveUpi.upiId,
          logoDataUrl: branding.logoDataUrl,
        });
        const docLabel =
          Number(inv.txn_type) === 27
            ? 'Estimate / Quotation'
            : Number(inv.txn_type) === 101
              ? 'POS Bill'
              : 'Tax Invoice';
        const res = await window.api.sendInvoiceEmail({
          toEmail: recipient,
          customerName: inv.party_name,
          partyId: inv.party_id,
          saveEmailToParty: true,
          invoiceNumber: inv.txn_ref_number_char,
          docLabel,
          companyName: branding.businessName,
          invoiceDate: inv.txn_date,
          totalAmount: inv.txn_total_amount,
          balanceDue: inv.txn_balance_amount,
          htmlContent: html,
          pdfFileName: `${inv.txn_ref_number_char}.pdf`,
          customSubject: emailModal.subject,
          customMessage: emailModal.bodyText,
        });
        if (res.success) {
          setSentEmailDocIds((prev) => ({ ...prev, [inv.txn_id]: true }));
          showToast('success', `Emailed ${inv.txn_ref_number_char}.pdf to ${recipient}!`);
          setEmailModal(null);
        } else {
          showToast('error', res.error || 'Email dispatch failed — use Open Mail App or link Gmail in Sync & Accounts.');
        }
      }
    } finally {
      setSendingEmailBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <MarketingPageHeader
        title={
          activeTab === 'reminders'
            ? 'Send Reminders'
            : activeTab === 'documents'
              ? 'Send Invoices & Receipts'
              : activeTab === 'logs'
                ? 'Broadcasting & Dispatch Logs'
                : 'Custom & Bulk Broadcast'
        }
        subtitle={
          activeTab === 'reminders'
            ? 'Send payment reminders with exact UPI QR links over WhatsApp or Email.'
            : activeTab === 'documents'
              ? 'Dispatch GST Invoices, POS Bills, Estimates, and Payment Receipts via WhatsApp PDF or Email.'
              : activeTab === 'logs'
                ? 'Track completed WhatsApp broadcasts, invoice dispatches, and delivery statuses.'
                : 'Send personalized WhatsApp bulk campaigns with anti-ban spacing and attachments.'
        }
        icon={
          activeTab === 'reminders' ? (
            <Wallet className="w-5 h-5" />
          ) : activeTab === 'documents' ? (
            <FileText className="w-5 h-5" />
          ) : activeTab === 'logs' ? (
            <History className="w-5 h-5" />
          ) : (
            <Megaphone className="w-5 h-5" />
          )
        }
        waState={waState}
        toast={toast}
        tabs={[]}
        hideWhatsAppPill={activeTab === 'logs'}
      />

      {/* =====================================================================
          TAB 3A: Custom & Bulk Message Broadcaster
      ===================================================================== */}
      {activeTab === 'bulk' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Party & Custom Phone Selector */}
          <div className="lg:col-span-6 bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-foreground">
                  Step 1 — Select Recipients ({totalSelectedCount} selected)
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  Pick from SQLite ledger (`kb_names`) or add one-off custom phone numbers below.
                </p>
              </div>
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setSelectedPartyIds(
                      filteredParties
                        .filter((p) => String(p.phone_number || '').trim().length > 0 && p.name_id != null)
                        .map((p) => Number(p.name_id))
                    )
                  }
                >
                  Select Filtered ({filteredParties.length})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSelectedPartyIds([]);
                    setCustomRecipients([]);
                  }}
                >
                  Clear
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'All Parties'],
                  ['customers', 'Customers Only'],
                  ['suppliers', 'Suppliers Only'],
                  ['with_phone', 'With Phone #'],
                  ['receivables', `Receivables Due > ${getActiveCurrencySymbol()}0`],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setRecipientFilter(mode)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors ${
                    recipientFilter === mode
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/50 border border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={partySearch}
                onChange={(e) => setPartySearch(e.target.value)}
                placeholder="Search party name or phone number..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-background border border-input rounded-lg"
              />
            </div>

            <div className="border border-border rounded-lg overflow-auto max-h-72">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 dark:bg-slate-800 border-b border-border text-[10px] uppercase tracking-wider text-muted-foreground sticky top-0 z-20">
                  <tr>
                    <th className="py-2.5 px-3 w-8" />
                    <th className="py-2.5 px-2 font-bold">Party Name</th>
                    <th className="py-2.5 px-2 font-bold">Phone</th>
                    <th className="py-2.5 px-2 font-bold text-right">Balance</th>
                    <th className="py-2.5 px-3 font-bold text-right">Quick</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredParties.map((p) => {
                    const pid = Number(p.name_id || 0);
                    const checked = selectedPartyIds.includes(pid);
                    const bal = Number(p.amount || 0);
                    return (
                      <tr key={pid} className="hover:bg-muted/40 transition-colors">
                        <td className="py-2 px-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedPartyIds((prev) =>
                                checked
                                  ? prev.filter((id) => id !== pid)
                                  : [...prev, pid]
                              )
                            }
                          />
                        </td>
                        <td className="py-2 px-2 font-semibold text-foreground">{p.full_name}</td>
                        <td className="py-2 px-2 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {p.phone_number || <span className="text-rose-500">No Phone</span>}
                        </td>
                        <td
                          className={`py-2 px-2 text-right font-semibold tabular-nums ${
                            bal > 0 ? 'text-emerald-600' : 'text-muted-foreground'
                          }`}
                        >
                          {getActiveCurrencySymbol()}{Math.abs(bal).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}{' '}
                          {bal > 0 ? 'Dr' : bal < 0 ? 'Cr' : ''}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={rowBusyId === `single-${pid}`}
                            onClick={() =>
                              void handleSendSingleBroadcaster(
                                pid || null,
                                p.full_name,
                                p.phone_number || '',
                                bal
                              )
                            }
                          >
                            Send
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Arbitrary Custom Numbers Input */}
            <div className="border-t border-border pt-3 space-y-2">
              <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5 text-primary" /> Add Non-Ledger / Custom Phone
                Numbers
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newCustomName}
                  onChange={(e) => setNewCustomName(e.target.value)}
                  placeholder="Name (optional)"
                  className="w-40 px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                />
                <input
                  type="text"
                  value={newCustomPhone}
                  onChange={(e) => setNewCustomPhone(e.target.value)}
                  placeholder="10-digit WhatsApp number"
                  className="flex-1 px-2.5 py-1.5 text-xs bg-background border border-input rounded-lg"
                />
                <Button size="sm" variant="outline" onClick={handleAddCustomPhone}>
                  <Plus className="w-3.5 h-3.5 mr-1" /> Add
                </Button>
              </div>
              {customRecipients.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {customRecipients.map((cr) => (
                    <span
                      key={cr.tempId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-[11px] font-bold"
                    >
                      {cr.name} ({cr.phone})
                      <button
                        type="button"
                        onClick={() =>
                          setCustomRecipients((prev) => prev.filter((x) => x.tempId !== cr.tempId))
                        }
                        className="hover:text-rose-500"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Compose Message, Media Attachment & Queue Control */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
              <h2 className="text-sm font-extrabold text-foreground">
                Step 2 — Compose Message & Media Attachment
              </h2>

              <input
                type="text"
                value={campaignTitle}
                onChange={(e) => setCampaignTitle(e.target.value)}
                placeholder="Campaign Title"
                className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg font-semibold"
              />

              <div className="flex flex-wrap gap-1.5">
                {[
                  '{{party_name}}',
                  '{{company_name}}',
                  '{{balance_due}}',
                  '{{phone}}',
                  '{{offer_headline}}',
                  '{{coupon_code}}',
                ].map((token) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => setMessageTemplate((t) => `${t} ${token}`)}
                    className="px-2 py-0.5 rounded-md bg-primary/10 text-primary font-mono text-[11px] font-bold hover:bg-primary/20"
                  >
                    +{token}
                  </button>
                ))}
              </div>

              <textarea
                rows={4}
                value={messageTemplate}
                onChange={(e) => setMessageTemplate(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-background border border-input rounded-lg"
              />

              {/* Live Personalized Preview */}
              <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/20 p-3 text-xs space-y-1">
                <div className="text-[10px] font-extrabold uppercase text-emerald-600">
                  Live Preview For: {firstPreviewName}
                </div>
                <div className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                  {renderForRecipient(firstPreviewName, firstPreviewBalance)}
                </div>
              </div>

              {/* Attachment Bar */}
              <div className="border-t border-border pt-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={handlePullActivePoster}>
                    <ImageIcon className="w-3.5 h-3.5 mr-1.5" /> Pull Active Poster
                  </Button>
                  <input
                    ref={mediaInputRef}
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={handleUploadAttachment}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => mediaInputRef.current?.click()}
                  >
                    <Upload className="w-3.5 h-3.5 mr-1.5" /> Upload Image / PDF
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void handleAttachUpiQr()}>
                    <QrCode className="w-3.5 h-3.5 mr-1.5" /> Attach UPI QR
                  </Button>
                  {attachedMedia && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAttachedMedia(null);
                        setAttachedPreviewUrl(null);
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1 text-rose-500" /> Remove
                    </Button>
                  )}
                </div>

                {attachedMedia && (
                  <div className="flex items-center gap-3 p-2.5 rounded-lg bg-muted/40 border border-border">
                    {attachedPreviewUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          useQrLightboxStore.getState().openQrLightbox({
                            title: attachedMedia.filename || 'Attached Media / UPI QR',
                            subtitle: 'Click-to-enlarge broadcast attachment preview',
                            src: attachedPreviewUrl,
                            fileName: attachedMedia.filename || 'broadcast-media.png',
                          })
                        }
                        className="shrink-0 group relative cursor-pointer"
                        title="Click to enlarge"
                      >
                        <img
                          src={attachedPreviewUrl}
                          alt="Attached preview"
                          className="w-14 h-14 object-cover rounded border border-border group-hover:ring-2 group-hover:ring-primary/50"
                        />
                      </button>
                    )}
                    <div className="min-w-0 text-xs">
                      <div className="font-bold text-foreground truncate">
                        {attachedMedia.filename}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {attachedMedia.mimeType}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <Button
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={() => void handleStartBulkCampaign()}
                disabled={totalSelectedCount === 0}
              >
                <Send className="w-4 h-4 mr-2" />
                Launch Bulk WhatsApp Broadcast ({totalSelectedCount} Recipients)
              </Button>
            </div>

            {/* Live Bulk Queue Progress Monitor */}
            {bulkProgress && (
              <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-extrabold text-foreground flex items-center gap-2">
                    {bulkProgress.status === 'RUNNING' && (
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    )}
                    Campaign Queue: {bulkProgress.status}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {bulkProgress.status === 'RUNNING' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void window.api.pauseWhatsAppBulk()}
                      >
                        <Pause className="w-3.5 h-3.5 mr-1" /> Pause
                      </Button>
                    )}
                    {bulkProgress.status === 'PAUSED' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void window.api.resumeWhatsAppBulk()}
                      >
                        <Play className="w-3.5 h-3.5 mr-1" /> Resume
                      </Button>
                    )}
                    {(bulkProgress.status === 'RUNNING' || bulkProgress.status === 'PAUSED') && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => void window.api.cancelWhatsAppBulk()}
                      >
                        <Square className="w-3.5 h-3.5 mr-1" /> Stop
                      </Button>
                    )}
                  </div>
                </div>

                <div className="w-full h-2.5 bg-muted rounded-full overflow-hidden border border-border">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{
                      width: `${
                        bulkProgress.total > 0
                          ? Math.round(
                              ((bulkProgress.sent + bulkProgress.failed + bulkProgress.skipped) /
                                bulkProgress.total) *
                                100
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>

                <div className="grid grid-cols-4 gap-2 text-center text-xs">
                  <div className="p-2 rounded bg-emerald-500/10 text-emerald-600 font-bold">
                    Sent: {bulkProgress.sent}
                  </div>
                  <div className="p-2 rounded bg-rose-500/10 text-rose-600 font-bold">
                    Failed: {bulkProgress.failed}
                  </div>
                  <div className="p-2 rounded bg-amber-500/10 text-amber-600 font-bold">
                    Skipped: {bulkProgress.skipped}
                  </div>
                  <div className="p-2 rounded bg-muted/40 border border-border font-bold">
                    Left: {bulkProgress.remaining}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3B: Receivable Payment Reminders (+ Exact Amount UPI QR)
      ===================================================================== */}
      {activeTab === 'reminders' && (
        <div className="space-y-4">
          <AutoWhatsAppToggleBar
            scopeKey="reminders"
            subjectLabel="payment reminders"
            dateAnchorLabel="due date"
          />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Pending Debtors</div>
              <div className="text-[22px] font-bold tracking-tight tabular-nums text-foreground mt-1">{debtorsList.length}</div>
            </div>
            <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Total Receivable</div>
              <div className="text-[22px] font-bold tracking-tight tabular-nums text-rose-600 mt-1">
                {getActiveCurrencySymbol()}{debtorsList.reduce((s, d) => s + Number(d.amount || 0), 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">With WhatsApp Phone</div>
              <div className="text-[22px] font-bold tracking-tight tabular-nums text-emerald-600 mt-1">
                {debtorsList.filter((d) => String(d.phone_number || '').replace(/\D/g, '').length >= 10).length}
              </div>
            </div>
            <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">With Saved Email</div>
              <div className="text-[22px] font-bold tracking-tight tabular-nums text-blue-600 mt-1">
                {debtorsList.filter((d) => Boolean(String(d.email || '').trim())).length}
              </div>
            </div>
          </div>

          <div className="bg-card border border-border rounded-xl shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                  Receivable Debtors Ledger (Pending Balance &gt; {getActiveCurrencySymbol()}0)
                </h2>
                <p className="text-[12px] text-muted-foreground mt-0.5">
                  Active Business UPI:{' '}
                  <strong className="text-primary">
                    {branding.effectiveUpi.upiId || 'Not configured yet (add under Cash & Bank → Business UPI ID)'}
                  </strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={docSearch}
                    onChange={(e) => setDocSearch(e.target.value)}
                    placeholder="Search debtor, phone, or email..."
                    className="h-9 pl-9 pr-3 text-[13px] bg-background border border-input rounded-lg w-60"
                  />
                </div>
                <Button
                  className="h-9 px-4 rounded-lg text-[13px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => void handleBulkRemindDebtors()}
                >
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                  Bulk Remind ({selectedDebtorIds.length || debtorsList.length})
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[560px]">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead className="bg-slate-50/90 dark:bg-slate-800 border-b border-border text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground sticky top-0 z-20">
                  <tr>
                    <th className="py-3 px-4 w-10">
                      <input
                        type="checkbox"
                        checked={
                          debtorsList.length > 0 && selectedDebtorIds.length === debtorsList.length
                        }
                        onChange={(e) =>
                          setSelectedDebtorIds(
                            e.target.checked
                              ? debtorsList.map((d) => Number(d.name_id)).filter((id) => id > 0)
                              : []
                          )
                        }
                      />
                    </th>
                    <th className="py-3 px-3 font-bold">Customer Name</th>
                    <th className="py-3 px-3 font-bold">Phone &amp; Email</th>
                    <th className="py-3 px-3 font-bold">State / City</th>
                    <th className="py-3 px-3 font-bold text-right">Receivable Due ({getActiveCurrencySymbol()})</th>
                    <th className="py-3 px-4 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {debtorsList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-muted-foreground">
                        No pending customer receivables found.
                      </td>
                    </tr>
                  ) : (
                    debtorsList.map((p) => {
                      const pid = Number(p.name_id || 0);
                      const checked = selectedDebtorIds.includes(pid);
                      return (
                        <tr key={pid} className="hover:bg-muted/40 transition-colors">
                          <td className="py-2.5 px-4">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedDebtorIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== pid)
                                    : [...prev, pid]
                                )
                              }
                            />
                          </td>
                          <td className="py-2.5 px-3 font-bold text-foreground">{p.full_name}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-mono text-slate-600 dark:text-slate-300">
                              {p.phone_number || <span className="text-rose-500">No Phone</span>}
                            </div>
                            {p.email && (
                              <div className="text-[11px] text-blue-600 dark:text-blue-400 truncate max-w-[200px]">
                                {p.email}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-muted-foreground">{p.name_state || '—'}</td>
                          <td className="py-2.5 px-3 text-right font-extrabold tabular-nums text-rose-600">
                            {getActiveCurrencySymbol()}
                            {Number(p.amount || 0).toLocaleString(getBaseCurrencyMeta().locale, {
                              minimumFractionDigits: 2,
                            })}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                size="sm"
                                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                                disabled={rowBusyId === `rem-${pid}`}
                                onClick={() => void handleSendPaymentReminder(p, false)}
                              >
                                {rowBusyId === `rem-${pid}` ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                                ) : (
                                  <QrCode className="w-3.5 h-3.5 mr-1" />
                                )}
                                Send Reminder + UPI QR
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openReminderEmailModal(p)}
                              >
                                <Mail className="w-3.5 h-3.5 mr-1 text-blue-600" />
                                Send Email
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void handleSendPaymentReminder(p, true)}
                              >
                                <ExternalLink className="w-3.5 h-3.5 mr-1" /> wa.me
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3C: Invoices, Estimates & Payment Receipts Desk
      ===================================================================== */}
      {activeTab === 'documents' && (
        <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-2.5 border-b border-border bg-card/60">
            {docKind === 'invoices' ? (
              <AutoWhatsAppToggleBar
                scopeKey="broadcast_invoices"
                subjectLabel="unpaid invoices & POS bills"
                dateAnchorLabel="invoice date"
              />
            ) : docKind === 'estimates' ? (
              <AutoWhatsAppToggleBar
                scopeKey="broadcast_estimates"
                subjectLabel="estimates & quotations"
                dateAnchorLabel="estimate date"
              />
            ) : (
              <AutoWhatsAppToggleBar
                scopeKey="broadcast_payments"
                subjectLabel="payment receipts"
                dateAnchorLabel="receipt date"
              />
            )}
          </div>

          {/* Primary Toolbar: Doc Type Switcher + Search + Refresh */}
          <div className="px-5 py-4 border-b border-border flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-card">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-muted/40 p-1.5 rounded-xl border border-border w-full lg:flex-1">
              <button
                type="button"
                onClick={() => setDocKind('invoices')}
                className={`w-full px-3.5 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 text-center border transition-all cursor-pointer ${
                  docKind === 'invoices'
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-background/70 border-border/60 text-slate-600 dark:text-slate-300 hover:bg-muted hover:text-foreground'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Sale Invoices &amp; POS Bills (
                  {dispatchInvoices.filter((d) => d.txn_type === 1 || d.txn_type === 101).length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDocKind('estimates')}
                className={`w-full px-3.5 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 text-center border transition-all cursor-pointer ${
                  docKind === 'estimates'
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-background/70 border-border/60 text-slate-600 dark:text-slate-300 hover:bg-muted hover:text-foreground'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Estimates / Quotations (
                  {dispatchInvoices.filter((d) => d.txn_type === 27).length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDocKind('payments')}
                className={`w-full px-3.5 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 text-center border transition-all cursor-pointer ${
                  docKind === 'payments'
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-background/70 border-border/60 text-slate-600 dark:text-slate-300 hover:bg-muted hover:text-foreground'
                }`}
              >
                <Receipt className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Payment Receipts ({dispatchPayments.length})</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  placeholder="Search bill #, customer, phone..."
                  className="h-9 pl-9 pr-3 text-[13px] bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary w-60"
                />
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void loadDispatchData()}
                disabled={loadingDocs}
                className="h-9 px-3 rounded-lg text-[13px] font-semibold"
              >
                <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loadingDocs ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
          </div>

          {/* Unified Single-Row Filter Strip + Bulk PDF Dispatch */}
          <div className="px-4 py-3 bg-muted/30 border-b border-border flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['ALL', 'All Records'],
                  ...(docKind !== 'payments'
                    ? ([
                        ['PAID', 'Paid'],
                        ['DUE', 'Unpaid / Partial'],
                      ] as const)
                    : []),
                  ['WITH_PHONE', 'Ready (With Phone)'],
                  ['MISSING_PHONE', 'Needs Phone'],
                  ['WITH_EMAIL', 'Has Email'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDocPayFilter(key as DocumentPaymentFilter)}
                  className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold whitespace-nowrap transition-colors ${
                    docPayFilter === key
                      ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                      : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {selectedDocIds.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-primary">
                  {selectedDocIds.length} selected
                </span>
                <Button
                  size="sm"
                  className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white text-[12.5px] font-semibold"
                  disabled={bulkPdfBusy}
                  onClick={() => void handleBulkSendSelectedDocs()}
                >
                  {bulkPdfBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Send className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  Send {selectedDocIds.length} PDFs on WhatsApp
                </Button>
              </div>
            )}
          </div>

          {/* Crisp, Properly Aligned Table (Opaque Header, Zero Overlap) */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead className="bg-slate-50/90 dark:bg-slate-800 border-b border-border text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
                <tr>
                  <th className="py-3 pl-5 pr-2 w-10">
                    <input
                      type="checkbox"
                      checked={
                        paginatedDocuments.length > 0 &&
                        paginatedDocuments.every((d) => selectedDocIds.includes(d.txn_id))
                      }
                      onChange={(e) => {
                        const pageIds = paginatedDocuments.map((d) => d.txn_id);
                        setSelectedDocIds((prev) =>
                          e.target.checked
                            ? Array.from(new Set([...prev, ...pageIds]))
                            : prev.filter((id) => !pageIds.includes(id))
                        );
                      }}
                    />
                  </th>
                  <th className="py-3 px-3 font-bold">Doc # &amp; Type</th>
                  <th className="py-3 px-3 font-bold">Date</th>
                  <th className="py-3 px-3 font-bold">Customer / Party</th>
                  <th className="py-3 px-3 font-bold">
                    {docKind === 'payments' ? 'Payment Mode' : 'Payment Status'}
                  </th>
                  <th className="py-3 px-3 font-bold">Phone &amp; Email</th>
                  <th className="py-3 px-3 font-bold text-right">Amount ({getActiveCurrencySymbol()})</th>
                  <th className="py-3 pl-3 pr-5 font-bold text-right">WhatsApp &amp; Email Dispatch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {paginatedDocuments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-14 text-center text-muted-foreground">
                      No matching documents found for the selected filter.
                    </td>
                  </tr>
                ) : docKind === 'payments' ? (
                  (paginatedDocuments as PaymentReceiptDispatchRow[]).map((pay) => {
                    const effectivePhone = phoneOverrideMap[pay.txn_id] ?? pay.party_phone;
                    const hasValidPhone = effectivePhone.replace(/\D/g, '').length >= 10;
                    const checked = selectedDocIds.includes(pay.txn_id);
                    const wasSent = Boolean(sentDocIds[pay.txn_id]);
                    return (
                      <tr key={pay.txn_id} className="hover:bg-muted/40 transition-colors">
                        <td className="py-3 pl-5 pr-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedDocIds((prev) =>
                                checked
                                  ? prev.filter((id) => id !== pay.txn_id)
                                  : [...prev, pay.txn_id]
                              )
                            }
                          />
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-bold text-foreground font-mono">
                            {pay.txn_ref_number_char}
                          </div>
                          <span className="inline-flex mt-0.5 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                            {pay.txn_type === 3 ? 'PAYMENT-IN' : 'PAYMENT-OUT'}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-muted-foreground font-mono text-[11px]">
                          {pay.txn_date}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-foreground">{pay.party_name}</div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20">
                            {pay.payment_mode}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="space-y-1">
                            <div className="relative inline-flex items-center">
                              <Phone
                                className={`w-3.5 h-3.5 absolute left-2.5 ${
                                  hasValidPhone ? 'text-emerald-600' : 'text-amber-500'
                                }`}
                              />
                              <input
                                type="text"
                                value={effectivePhone}
                                onChange={(e) =>
                                  setPhoneOverrideMap((m) => ({
                                    ...m,
                                    [pay.txn_id]: e.target.value,
                                  }))
                                }
                                placeholder="10-digit WhatsApp #"
                                className="pl-8 pr-2.5 py-1.5 text-xs bg-background border border-input rounded-lg font-mono w-44 focus:outline-none focus:border-primary"
                              />
                            </div>
                            {pay.party_email && (
                              <div className="text-[10.5px] text-blue-600 dark:text-blue-400 truncate max-w-[176px]">
                                ✉️ {pay.party_email}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-extrabold tabular-nums text-foreground whitespace-nowrap">
                          {getActiveCurrencySymbol()}
                          {pay.total_amount.toLocaleString(getBaseCurrencyMeta().locale, {
                            minimumFractionDigits: 2,
                          })}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {(wasSent || sentEmailDocIds[pay.txn_id]) && (
                              <span className="text-[10px] font-bold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                                {sentEmailDocIds[pay.txn_id] ? 'Emailed ✓' : 'Sent ✓'}
                              </span>
                            )}
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700 text-white"
                              disabled={rowBusyId === `pay-${pay.txn_id}`}
                              onClick={() => void handleSendPaymentReceiptPdf(pay, false)}
                            >
                              {rowBusyId === `pay-${pay.txn_id}` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                              ) : (
                                <Send className="w-3.5 h-3.5 mr-1.5" />
                              )}
                              Send PDF
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openDocumentEmailModal('payment', pay)}
                            >
                              <Mail className="w-3.5 h-3.5 mr-1 text-blue-600" />
                              Send Email
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleSendPaymentReceiptPdf(pay, true)}
                            >
                              <ExternalLink className="w-3.5 h-3.5 mr-1" />
                              wa.me
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  (paginatedDocuments as InvoiceDispatchRow[]).map((inv) => {
                    const effectivePhone = phoneOverrideMap[inv.txn_id] ?? inv.party_phone;
                    const hasValidPhone = effectivePhone.replace(/\D/g, '').length >= 10;
                    const checked = selectedDocIds.includes(inv.txn_id);
                    const wasSent = Boolean(sentDocIds[inv.txn_id]);
                    const isPaid = inv.txn_status === 3 || inv.txn_balance_amount <= 0.01;
                    const isPartial =
                      !isPaid && inv.txn_cash_amount > 0 && inv.txn_balance_amount > 0.01;

                    return (
                      <tr key={inv.txn_id} className="hover:bg-muted/40 transition-colors">
                        <td className="py-3.5 pl-5 pr-2 align-top">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedDocIds((prev) =>
                                checked
                                  ? prev.filter((id) => id !== inv.txn_id)
                                  : [...prev, inv.txn_id]
                              )
                            }
                          />
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap align-top">
                          <div className="font-semibold text-foreground tabular-nums">
                            {inv.txn_ref_number_char}
                          </div>
                          <span
                            className={`inline-flex mt-1 text-[10.5px] font-semibold px-2 py-0.5 rounded-md leading-none whitespace-nowrap ${
                              inv.txn_type === 101
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : inv.txn_type === 27
                                  ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                                  : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                            }`}
                          >
                            {inv.txn_type === 101
                              ? 'POS BILL'
                              : inv.txn_type === 27
                                ? 'ESTIMATE'
                                : 'SALE INVOICE'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap text-muted-foreground tabular-nums text-[12.5px] align-top">
                          {inv.txn_date}
                        </td>
                        <td className="py-3.5 px-3 align-top">
                          <div className="text-[13.5px] font-medium text-foreground">{inv.party_name}</div>
                          {inv.party_gstin && (
                            <div className="text-[11px] tabular-nums text-muted-foreground mt-0.5">
                              GSTIN: {inv.party_gstin}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap align-top">
                          {isPaid ? (
                            <span className="inline-flex px-2.5 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                              Paid
                            </span>
                          ) : isPartial ? (
                            <div className="flex flex-col items-start gap-1.5">
                              <span className="inline-flex px-2.5 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                                Partial
                              </span>
                              <div className="text-[11px] font-semibold text-rose-600 tabular-nums">
                                Due {getActiveCurrencySymbol()}{inv.txn_balance_amount.toLocaleString(getBaseCurrencyMeta().locale)}
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-col items-start gap-1.5">
                              <span className="inline-flex px-2.5 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/25">
                                Unpaid
                              </span>
                              <div className="text-[11px] font-semibold text-rose-600 tabular-nums">
                                Due {getActiveCurrencySymbol()}{inv.txn_balance_amount.toLocaleString(getBaseCurrencyMeta().locale)}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap align-top">
                          <div className="space-y-1">
                            <div className="relative inline-flex items-center">
                              <Phone
                                className={`w-3.5 h-3.5 absolute left-2.5 ${
                                  hasValidPhone ? 'text-emerald-600' : 'text-amber-500'
                                }`}
                              />
                              <input
                                type="text"
                                value={effectivePhone}
                                onChange={(e) =>
                                  setPhoneOverrideMap((m) => ({
                                    ...m,
                                    [inv.txn_id]: e.target.value,
                                  }))
                                }
                                placeholder="10-digit WhatsApp #"
                                className="pl-8 pr-2.5 py-1.5 text-xs bg-background border border-input rounded-lg font-mono w-44 focus:outline-none focus:border-primary"
                              />
                            </div>
                            {inv.party_email && (
                              <div className="text-[10.5px] text-blue-600 dark:text-blue-400 truncate max-w-[176px]">
                                ✉️ {inv.party_email}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="font-extrabold tabular-nums text-foreground">
                            {getActiveCurrencySymbol()}
                            {inv.txn_total_amount.toLocaleString(getBaseCurrencyMeta().locale, {
                              minimumFractionDigits: 2,
                            })}
                          </div>
                          {inv.txn_cash_amount > 0 && inv.txn_balance_amount > 0.01 && (
                            <div className="text-[10px] text-emerald-600 font-semibold tabular-nums">
                              Paid: {getActiveCurrencySymbol()}{inv.txn_cash_amount.toLocaleString(getBaseCurrencyMeta().locale)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {(wasSent || sentEmailDocIds[inv.txn_id]) && (
                              <span className="text-[10px] font-bold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                                {sentEmailDocIds[inv.txn_id] ? 'Emailed ✓' : 'Sent ✓'}
                              </span>
                            )}
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700 text-white"
                              disabled={rowBusyId === `inv-${inv.txn_id}`}
                              onClick={() => void handleSendInvoicePdf(inv, false)}
                            >
                              {rowBusyId === `inv-${inv.txn_id}` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                              ) : (
                                <Send className="w-3.5 h-3.5 mr-1.5" />
                              )}
                              Send PDF
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openDocumentEmailModal('invoice', inv)}
                            >
                              <Mail className="w-3.5 h-3.5 mr-1 text-blue-600" />
                              Send Email
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleSendInvoicePdf(inv, true)}
                            >
                              <ExternalLink className="w-3.5 h-3.5 mr-1" />
                              wa.me
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Clean Pagination Footer */}
          {visibleDocuments.length > 0 && (
            <div className="px-5 py-3 bg-muted/30 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-muted-foreground">
                Showing{' '}
                <strong className="text-foreground">
                  {(docPage - 1) * DOC_PAGE_SIZE + 1}–
                  {Math.min(docPage * DOC_PAGE_SIZE, visibleDocuments.length)}
                </strong>{' '}
                of <strong className="text-foreground">{visibleDocuments.length}</strong> records
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={docPage <= 1}
                  onClick={() => setDocPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="w-3.5 h-3.5 mr-1" /> Prev
                </Button>
                <span className="px-2.5 font-bold text-foreground">
                  Page {docPage} / {totalDocPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={docPage >= totalDocPages}
                  onClick={() => setDocPage((p) => Math.min(totalDocPages, p + 1))}
                >
                  Next <ChevronRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 3D: Broadcast & Dispatch Logs (Scoped)
      ===================================================================== */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          {campaigns.length > 0 && (
            <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-2.5">
              <div className="text-xs font-extrabold text-foreground">
                Recent Bulk Campaigns ({campaigns.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {campaigns.slice(0, 6).map((c) => (
                  <div
                    key={c.campaign_id}
                    className="p-3 rounded-lg bg-muted/30 border border-border text-xs space-y-1"
                  >
                    <div className="font-bold text-foreground truncate">{c.title}</div>
                    <div className="text-[10px] text-muted-foreground">{c.created_at}</div>
                    <div className="flex items-center justify-between text-[11px] font-bold pt-1">
                      <span className="text-emerald-600">
                        Sent: {c.sent_count}/{c.total_recipients}
                      </span>
                      <span className="text-slate-600 dark:text-slate-300">{c.status}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <ScopedHistoryLogsPanel
            title="Broadcasting & Document Dispatch History"
            subtitle="Scoped strictly to Bulk Broadcasts, Payment Reminders, GST Invoice PDFs & Payment Receipts."
            messageTypes={[
              'PROMO_POSTER',
              'CUSTOM_BROADCAST',
              'INVOICE_PDF',
              'PAYMENT_REMINDER',
              'PAYMENT_RECEIPT',
              'STORE_CONFIRMATION',
            ]}
            typeLabels={{
              PROMO_POSTER: 'Poster Broadcast',
              CUSTOM_BROADCAST: 'Custom Broadcast',
              INVOICE_PDF: 'Invoice / Estimate PDF',
              PAYMENT_REMINDER: 'Payment Reminder',
              PAYMENT_RECEIPT: 'Payment Receipt PDF',
              STORE_CONFIRMATION: 'Order Confirmation',
            }}
          />
        </div>
      )}

      {/* Email Dispatch Modal (Send Reminders & Send Invoices / Receipts) */}
      {emailModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEmailModal(null);
          }}
        >
          <div className="bg-card border border-border rounded-2xl w-full max-w-lg p-5 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-extrabold text-foreground">
                  Send Email to {emailModal.partyName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEmailModal(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="font-bold text-foreground block mb-1">Recipient Email *</label>
              <input
                type="email"
                value={emailModal.toEmail}
                onChange={(e) =>
                  setEmailModal((prev) => (prev ? { ...prev, toEmail: e.target.value } : null))
                }
                placeholder="customer@example.com"
                className="w-full px-3 py-1.5 bg-background border border-input rounded-lg font-medium"
              />
            </div>

            <div>
              <label className="font-bold text-foreground block mb-1">Subject</label>
              <input
                type="text"
                value={emailModal.subject}
                onChange={(e) =>
                  setEmailModal((prev) => (prev ? { ...prev, subject: e.target.value } : null))
                }
                className="w-full px-3 py-1.5 bg-background border border-input rounded-lg"
              />
            </div>

            <div>
              <label className="font-bold text-foreground block mb-1">Message Body</label>
              <textarea
                rows={5}
                value={emailModal.bodyText}
                onChange={(e) =>
                  setEmailModal((prev) => (prev ? { ...prev, bodyText: e.target.value } : null))
                }
                className="w-full px-3 py-2 bg-background border border-input rounded-lg font-sans"
              />
            </div>

            {(emailModal.kind === 'invoice' || emailModal.kind === 'payment') && (
              <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-700 dark:text-blue-300 font-semibold">
                📎 Formatted PDF attachment will be generated &amp; emailed automatically via your linked Gmail / SMTP account.
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
              <a
                href={emailModal.mailtoFallbackUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted font-bold text-muted-foreground hover:text-foreground"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open Mail App Fallback
              </a>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setEmailModal(null)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={sendingEmailBusy}
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                  onClick={() => void handleDispatchModalEmail()}
                >
                  {sendingEmailBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Mail className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  Send Email Now
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
