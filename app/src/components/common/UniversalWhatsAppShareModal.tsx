import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  MessageSquare,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Send,
  Smartphone,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { Button } from '../ui/button';
import { usePartyStore } from '../../store/party.store';
import { useCompanyStore } from '../../store/company.store';
import { useBankingStore } from '../../store/banking.store';
import { usePrintStore } from '../../store/print.store';
import { useUIStore } from '../../store/ui.store';
import {
  mapDocumentTypeToMessageType,
  sanitizeClientPhoneForWhatsApp,
  useWhatsAppShareStore,
} from '../../store/whatsapp-share.store';
import { useEmailShareStore } from '../../store/email-share.store';
import { resolveEffectiveUpi } from '../../utils/print-calculations';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { shouldAutoAttachPdf } from '../../utils/messaging';

interface ShareRecipientItem {
  key: string;
  partyId: number | null;
  partyName: string;
  phoneNumber: string; // sanitized e.g. 919876543210
  displayPhone: string;
  source: 'party' | 'custom';
}

export const UniversalWhatsAppShareModal: React.FC = () => {
  useActiveCurrencySymbol();
  const { isOpen, payload, waStatus, closeWhatsAppShare, refreshWaStatus } = useWhatsAppShareStore();
  const { parties, loadParties } = usePartyStore();
  const { activeCompany } = useCompanyStore();
  const { accounts: bankAccounts, loadAccounts } = useBankingStore();
  const { config: printConfig, loadConfig: loadPrintConfig } = usePrintStore();
  const { setCurrentRoute } = useUIStore();

  const [recipients, setRecipients] = useState<ShareRecipientItem[]>([]);
  const [partySearch, setPartySearch] = useState('');
  const [partyTypeFilter, setPartyTypeFilter] = useState<'ALL' | 'CUSTOMER' | 'SUPPLIER'>('ALL');
  const [countryCode, setCountryCode] = useState('91');
  const [customPhoneInput, setCustomPhoneInput] = useState('');
  const [customLabelInput, setCustomLabelInput] = useState('');

  const [messageText, setMessageText] = useState('');
  const [attachPdf, setAttachPdf] = useState(true);
  const [includeUpi, setIncludeUpi] = useState(true);
  const [attachUpiQrImage, setAttachUpiQrImage] = useState(false);

  const [sending, setSending] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  const effectiveUpi = useMemo(
    () => resolveEffectiveUpi(printConfig, activeCompany, bankAccounts).upiId,
    [printConfig, activeCompany, bankAccounts]
  );

  const isWaConnected = waStatus.status === 'CONNECTED';
  const hasPdfCapability = Boolean(payload?.pdfHtml || payload?.pdfHtmlBuilder);

  useEffect(() => {
    if (!isOpen || !payload) return;

    void refreshWaStatus();
    if (parties.length === 0) void loadParties();
    if (bankAccounts.length === 0) void loadAccounts();
    void loadPrintConfig();

    setMessageText(payload.defaultMessage || '');
    setAttachPdf(Boolean(payload.pdfHtml || payload.pdfHtmlBuilder) && shouldAutoAttachPdf());
    setIncludeUpi(
      Boolean(
        payload.includeUpiQrOption &&
          ((payload.balanceDue ?? 0) > 0 || (payload.upiAmount ?? payload.amount ?? 0) > 0)
      )
    );
    setAttachUpiQrImage(false);
    setFeedback(null);
    setPartySearch('');
    setCustomPhoneInput('');
    setCustomLabelInput('');

    // Pre-populate default recipient cleanly from payload / matched party
    const initialList: ShareRecipientItem[] = [];
    const matchedParty =
      (payload.defaultPartyId
        ? parties.find((p) => p.name_id === payload.defaultPartyId)
        : undefined) ||
      (payload.defaultPartyName
        ? parties.find(
            (p) => p.full_name.trim().toLowerCase() === payload.defaultPartyName!.trim().toLowerCase()
          )
        : undefined);

    const rawPhone = payload.defaultPhone || matchedParty?.phone_number || '';
    const sanitized = sanitizeClientPhoneForWhatsApp(rawPhone);
    if (sanitized) {
      const pid = matchedParty?.name_id ?? payload.defaultPartyId ?? null;
      const pname = payload.defaultPartyName || matchedParty?.full_name || 'Customer';
      initialList.push({
        key: pid ? `party-${pid}` : `custom-${sanitized}`,
        partyId: pid,
        partyName: pname,
        phoneNumber: sanitized,
        displayPhone: `+${sanitized}`,
        source: pid ? 'party' : 'custom',
      });
    }
    setRecipients(initialList);
  }, [isOpen, payload]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) {
        closeWhatsAppShare();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, sending, closeWhatsAppShare]);

  const filteredParties = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    return parties
      .filter((p) => {
        if (!p.phone_number || !sanitizeClientPhoneForWhatsApp(p.phone_number)) return false;
        if (partyTypeFilter === 'CUSTOMER' && p.name_type !== 1 && p.name_type !== 3) return false;
        if (partyTypeFilter === 'SUPPLIER' && p.name_type !== 2 && p.name_type !== 3) return false;
        if (!q) return true;
        return (
          p.full_name.toLowerCase().includes(q) ||
          (p.phone_number || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [parties, partySearch, partyTypeFilter]);

  const isPartySelected = (partyId: number) =>
    recipients.some((r) => r.partyId === partyId);

  const togglePartyRecipient = (party: any) => {
    const sanitized = sanitizeClientPhoneForWhatsApp(party.phone_number || '');
    if (!sanitized) return;
    setRecipients((prev) => {
      if (prev.some((r) => r.partyId === party.name_id)) {
        return prev.filter((r) => r.partyId !== party.name_id);
      }
      if (prev.some((r) => r.phoneNumber === sanitized)) {
        return prev;
      }
      return [
        ...prev,
        {
          key: `party-${party.name_id}`,
          partyId: party.name_id,
          partyName: party.full_name,
          phoneNumber: sanitized,
          displayPhone: `+${sanitized}`,
          source: 'party',
        },
      ];
    });
  };

  const buildCustomPhoneFromInputs = (): ShareRecipientItem | null => {
    const digits = customPhoneInput.replace(/[^0-9]/g, '');
    if (!digits) return null;
    const cc = countryCode.replace(/[^0-9]/g, '') || '91';
    const combined =
      digits.length === 10
        ? `${cc}${digits}`
        : digits.length === 11 && digits.startsWith('0')
        ? `${cc}${digits.slice(1)}`
        : digits;
    if (combined.length < 10 || combined.length > 15) return null;
    return {
      key: `custom-${combined}`,
      partyId: null,
      partyName: customLabelInput.trim() || `WhatsApp +${combined}`,
      phoneNumber: combined,
      displayPhone: `+${combined}`,
      source: 'custom',
    };
  };

  const handleAddCustomNumber = () => {
    const item = buildCustomPhoneFromInputs();
    if (!item) {
      setFeedback({
        kind: 'error',
        text: 'Enter a valid 10–15 digit phone number before adding.',
      });
      return;
    }
    setRecipients((prev) => {
      if (prev.some((r) => r.phoneNumber === item.phoneNumber)) return prev;
      return [...prev, item];
    });
    setCustomPhoneInput('');
    setCustomLabelInput('');
    setFeedback(null);
  };

  const handleRemoveRecipient = (key: string) => {
    setRecipients((prev) => prev.filter((r) => r.key !== key));
  };

  const resolveOutgoingHtml = async (): Promise<string> => {
    if (!payload) return '';
    if (payload.pdfHtmlBuilder) {
      return await payload.pdfHtmlBuilder();
    }
    return payload.pdfHtml || '';
  };

  const resolveComposedMessage = (): string => {
    let text = messageText.trim();
    if (includeUpi && effectiveUpi) {
      const upiAmt =
        payload?.upiAmount ??
        ((payload?.balanceDue ?? 0) > 0 ? payload?.balanceDue : payload?.amount) ??
        0;
      const amtLabel = upiAmt > 0 ? ` | Amount: ${getActiveCurrencySymbol()}${Number(upiAmt).toFixed(2)}` : '';
      if (!text.includes(effectiveUpi)) {
        text += `\n\nPay via UPI ID: ${effectiveUpi}${amtLabel}`;
      }
    }
    return text;
  };

  const handleGoToWhatsAppQrLink = () => {
    (window as any).__bgsPendingMarketingTab = 'connect';
    window.dispatchEvent(new CustomEvent('bgs:open-marketing-tab', { detail: { tab: 'connect' } }));
    closeWhatsAppShare();
    setCurrentRoute('marketing');
  };

  const handleCopyMessage = async () => {
    const finalMsg = resolveComposedMessage();
    await navigator.clipboard.writeText(finalMsg);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 1800);
  };

  const handleSavePdfLocal = async () => {
    if (!payload || !hasPdfCapability) return;
    setExportingPdf(true);
    setFeedback(null);
    try {
      const html = await resolveOutgoingHtml();
      if (!html) {
        setFeedback({ kind: 'error', text: 'Document layout is empty and cannot be exported.' });
        return;
      }
      const res = await window.api.exportPdf(html, {
        defaultFileName: `${(payload.pdfFileName || payload.refNumber || 'Document').replace(/[^a-zA-Z0-9._-]+/g, '_')}.pdf`,
        paperSize: payload.paperSize || 'A4',
        isThermal: Boolean(payload.isThermal),
      });
      if (res?.success) {
        setFeedback({
          kind: 'success',
          text: res.filePath ? `Saved PDF to ${res.filePath}` : 'PDF exported successfully!',
        });
      } else if (!res?.canceled) {
        setFeedback({ kind: 'error', text: res?.error || 'PDF export failed.' });
      }
    } catch (err: any) {
      setFeedback({ kind: 'error', text: err?.message || 'PDF export failed.' });
    } finally {
      setExportingPdf(false);
    }
  };

  const handleSend = async (forceFallback = false) => {
    if (!payload) return;

    // Auto-include typed custom number if user hasn't clicked +Add yet
    let targetList = [...recipients];
    const pendingCustom = buildCustomPhoneFromInputs();
    if (pendingCustom && !targetList.some((r) => r.phoneNumber === pendingCustom.phoneNumber)) {
      targetList = [...targetList, pendingCustom];
      setRecipients(targetList);
      setCustomPhoneInput('');
      setCustomLabelInput('');
    }

    if (targetList.length === 0) {
      setFeedback({
        kind: 'error',
        text: 'Select at least one party or enter a valid custom WhatsApp phone number.',
      });
      return;
    }

    const finalMessage = resolveComposedMessage();
    const messageType = payload.messageType || mapDocumentTypeToMessageType(payload.documentType);

    setSending(true);
    setFeedback(null);

    try {
      const useLinkedSession = isWaConnected && !forceFallback;

      if (!useLinkedSession) {
        let opened = 0;
        let lastErr = '';
        for (const r of targetList) {
          const res = await window.api.openWhatsAppFallback({
            partyId: r.partyId,
            partyName: r.partyName,
            phoneNumber: r.phoneNumber,
            message: finalMessage,
            messageType,
            refNumber: payload.refNumber || '',
          });
          if (res?.success) opened++;
          else if (res?.error) lastErr = res.error;
        }
        if (opened > 0) {
          setFeedback({
            kind: 'success',
            text:
              hasPdfCapability && attachPdf
                ? `Opened WhatsApp (wa.me) for ${opened} recipient(s). Link WhatsApp QR in Marketing for one-click automatic PDF file attachment.`
                : `Opened WhatsApp (wa.me) for ${opened} recipient(s).`,
          });
          setTimeout(() => closeWhatsAppShare(), 1400);
        } else {
          setFeedback({ kind: 'error', text: lastErr || 'Could not open WhatsApp chat.' });
        }
        return;
      }

      // Linked WhatsApp Web direct send!
      let mediaPayload: { base64Data: string; mimeType: string; filename: string } | null = null;

      if (hasPdfCapability && attachPdf) {
        const html = await resolveOutgoingHtml();
        if (!html) {
          setFeedback({ kind: 'error', text: 'Failed generating PDF HTML for attachment.' });
          return;
        }

        if (targetList.length === 1) {
          const single = targetList[0];
          const res = await window.api.sendWhatsAppInvoicePdf({
            htmlContent: html,
            fileName: payload.pdfFileName || payload.refNumber || 'Document',
            paperSize: payload.paperSize || 'A4',
            isThermal: Boolean(payload.isThermal),
            partyId: single.partyId,
            partyName: single.partyName,
            phoneNumber: single.phoneNumber,
            message: finalMessage,
            refNumber: payload.refNumber || '',
            messageType,
          });
          if (res?.success) {
            setFeedback({
              kind: 'success',
              text: `PDF & message delivered via WhatsApp to ${single.partyName} (+${single.phoneNumber})!`,
            });
            setTimeout(() => closeWhatsAppShare(), 1400);
          } else {
            setFeedback({ kind: 'error', text: res?.error || 'WhatsApp PDF dispatch failed.' });
          }
          return;
        }

        const pdfRes = await window.api.renderWhatsAppPdfBase64({
          htmlContent: html,
          fileName: payload.pdfFileName || payload.refNumber || 'Document',
          paperSize: payload.paperSize || 'A4',
          isThermal: Boolean(payload.isThermal),
        });
        if (!pdfRes?.success || !pdfRes.base64Data) {
          setFeedback({ kind: 'error', text: pdfRes?.error || 'Failed rendering PDF attachment.' });
          return;
        }
        mediaPayload = {
          base64Data: pdfRes.base64Data,
          mimeType: 'application/pdf',
          filename: pdfRes.filename,
        };
      } else if (attachUpiQrImage && effectiveUpi) {
        const upiAmt =
          payload.upiAmount ??
          ((payload.balanceDue ?? 0) > 0 ? payload.balanceDue : payload.amount) ??
          0;
        const uri = `upi://pay?pa=${encodeURIComponent(effectiveUpi)}&pn=${encodeURIComponent(
          activeCompany?.name || 'Merchant'
        )}${upiAmt > 0 ? `&am=${Number(upiAmt).toFixed(2)}` : ''}&tn=${encodeURIComponent(
          payload.refNumber || 'Payment'
        )}&cu=INR`;
        const dataUrl = await QRCode.toDataURL(uri, { width: 420, margin: 2 });
        mediaPayload = {
          base64Data: dataUrl.replace(/^data:image\/png;base64,/, ''),
          mimeType: 'image/png',
          filename: `UPI_QR_${(payload.refNumber || 'Pay').replace(/[^a-zA-Z0-9_-]+/g, '_')}.png`,
        };
      }

      if (targetList.length === 1) {
        const single = targetList[0];
        const res = await window.api.sendWhatsAppMessage({
          partyId: single.partyId,
          partyName: single.partyName,
          phoneNumber: single.phoneNumber,
          message: finalMessage,
          messageType,
          refNumber: payload.refNumber || '',
          media: mediaPayload,
        });
        if (res?.success) {
          setFeedback({
            kind: 'success',
            text: `Delivered via WhatsApp to ${single.partyName} (+${single.phoneNumber})!`,
          });
          setTimeout(() => closeWhatsAppShare(), 1400);
        } else {
          setFeedback({ kind: 'error', text: res?.error || 'WhatsApp dispatch failed.' });
        }
      } else {
        const res = await window.api.sendWhatsAppBulk({
          campaignTitle: payload.title || `Share ${payload.refNumber || 'Document'}`,
          category: messageType,
          messageType,
          refNumber: payload.refNumber || '',
          messageTemplate: finalMessage,
          recipients: targetList.map((r) => ({
            partyId: r.partyId,
            partyName: r.partyName,
            phoneNumber: r.phoneNumber,
            renderedMessage: finalMessage,
            refNumber: payload.refNumber || '',
          })),
          media: mediaPayload,
        });
        if (res?.success) {
          setFeedback({
            kind: 'success',
            text: `WhatsApp multi-recipient broadcast queued for ${targetList.length} contacts!`,
          });
          setTimeout(() => closeWhatsAppShare(), 1500);
        } else {
          setFeedback({ kind: 'error', text: res?.error || 'Bulk dispatch failed.' });
        }
      }
    } catch (err: any) {
      setFeedback({ kind: 'error', text: err?.message || String(err) });
    } finally {
      setSending(false);
    }
  };

  if (!isOpen || !payload) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !sending) {
          closeWhatsAppShare();
        }
      }}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] bg-card text-foreground border border-border rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-border bg-muted/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-600/15 text-emerald-600 flex items-center justify-center shrink-0">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm truncate">{payload.title}</h3>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                {payload.refNumber && (
                  <span className="font-mono font-semibold text-foreground">{payload.refNumber}</span>
                )}
                {payload.date && <span>• {payload.date.slice(0, 10)}</span>}
                {typeof payload.amount === 'number' && (
                  <span>• Total: {getActiveCurrencySymbol()}{Number(payload.amount).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}</span>
                )}
                {typeof payload.balanceDue === 'number' && payload.balanceDue > 0 && (
                  <span className="text-rose-600 font-semibold">
                    • Due: {getActiveCurrencySymbol()}{Number(payload.balanceDue).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isWaConnected ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Connected {waStatus.phoneNumber ? `+${waStatus.phoneNumber}` : 'WhatsApp'}
              </span>
            ) : (
              <button
                type="button"
                onClick={handleGoToWhatsAppQrLink}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[11px] font-semibold transition-colors"
                title="Open WhatsApp QR Link Setup in Marketing Studio"
              >
                <QrCode className="w-3.5 h-3.5" />
                Link WhatsApp QR
              </button>
            )}
            <button
              type="button"
              disabled={sending}
              onClick={closeWhatsAppShare}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Close WhatsApp Share Modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT COLUMN: Recipients (Parties + Custom Numbers) */}
          <div className="lg:col-span-5 flex flex-col gap-3 min-w-0">
            {/* Active Selected Recipients Chips */}
            <div className="border border-border rounded-lg p-3 bg-muted/20">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-primary" />
                  Recipients ({recipients.length})
                </span>
                {recipients.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setRecipients([])}
                    className="text-[11px] text-rose-600 hover:underline font-medium"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {recipients.length === 0 ? (
                <div className="text-xs text-muted-foreground italic py-1.5">
                  Pick one or more parties below, or enter any phone number.
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {recipients.map((r) => (
                    <span
                      key={r.key}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-xs font-medium text-emerald-800 dark:text-emerald-200"
                    >
                      <span className="truncate max-w-[130px]">{r.partyName}</span>
                      <span className="text-[10px] opacity-80 font-mono">{r.displayPhone}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveRecipient(r.key)}
                        className="hover:text-rose-600 transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Any Custom Phone Number Input */}
            <div className="border border-border rounded-lg p-3 space-y-2 bg-card">
              <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                Enter Any WhatsApp Number
              </label>
              <div className="flex items-center gap-1.5">
                <div className="flex items-center border border-border rounded-md bg-background px-2 h-8 shrink-0">
                  <span className="text-xs text-muted-foreground mr-0.5">+</span>
                  <input
                    type="text"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                    className="w-9 bg-transparent text-xs font-mono font-semibold focus:outline-none"
                    placeholder="91"
                    title="Country calling code (default 91 for India)"
                  />
                </div>
                <input
                  type="tel"
                  value={customPhoneInput}
                  onChange={(e) => setCustomPhoneInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomNumber();
                    }
                  }}
                  placeholder="Phone number (10–15 digits)"
                  className="flex-1 h-8 px-2.5 text-xs border border-border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleAddCustomNumber}
                  className="h-8 px-2.5 gap-1 text-xs shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </Button>
              </div>
              <input
                type="text"
                value={customLabelInput}
                onChange={(e) => setCustomLabelInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomNumber();
                  }
                }}
                placeholder="Optional contact label (e.g. CA Office / Partner / Alternate Mobile)"
                className="w-full h-7 px-2.5 text-[11px] border border-border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            {/* Searchable Party Directory Picker */}
            <div className="border border-border rounded-lg flex flex-col overflow-hidden bg-card flex-1 min-h-[210px]">
              <div className="p-2.5 border-b border-border space-y-2 bg-muted/20">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Party Catalog
                  </span>
                  <div className="flex items-center gap-1">
                    {(['ALL', 'CUSTOMER', 'SUPPLIER'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setPartyTypeFilter(tab)}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                          partyTypeFilter === tab
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {tab === 'ALL' ? 'All' : tab === 'CUSTOMER' ? 'Customers' : 'Suppliers'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-muted-foreground" />
                  <input
                    type="text"
                    value={partySearch}
                    onChange={(e) => setPartySearch(e.target.value)}
                    placeholder="Search saved party name or mobile..."
                    className="w-full h-7 pl-8 pr-2.5 text-xs border border-border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
              </div>

              <div className="flex-1 max-h-52 overflow-y-auto divide-y divide-border/60">
                {filteredParties.length === 0 ? (
                  <div className="p-4 text-center text-xs text-muted-foreground">
                    No parties with phone numbers match your search.
                  </div>
                ) : (
                  filteredParties.map((p) => {
                    const pid = Number(p.name_id || 0);
                    const checked = isPartySelected(pid);
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => togglePartyRecipient(p)}
                        className={`w-full px-3 py-2 flex items-center justify-between text-left hover:bg-muted/50 transition-colors ${
                          checked ? 'bg-emerald-500/10' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-border bg-background'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{p.full_name}</div>
                            <div className="text-[10px] text-muted-foreground font-mono">
                              {p.phone_number}
                            </div>
                          </div>
                        </div>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                          {p.name_type === 2 ? 'Supplier' : p.name_type === 3 ? 'Both' : 'Customer'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Message Editor, PDF Attachment & UPI Options */}
          <div className="lg:col-span-7 flex flex-col gap-3 min-w-0">
            <div className="border border-border rounded-lg p-3.5 bg-card space-y-2 flex-1 flex flex-col min-w-0">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  WhatsApp Message Text
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMessageText(payload.defaultMessage || '')}
                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                    title="Reset to generated summary"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyMessage}
                    className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline font-medium"
                  >
                    {copiedText ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedText ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <textarea
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                rows={9}
                className="w-full flex-1 min-h-[180px] p-3 text-xs leading-relaxed border border-border rounded-lg bg-background focus:outline-none focus:ring-1 focus:ring-primary font-sans resize-y"
                placeholder="Write WhatsApp message..."
              />

              {/* Attachment & UPI Toggles */}
              <div className="pt-2 space-y-2">
                {hasPdfCapability && (
                  <label className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-border bg-muted/25 cursor-pointer hover:bg-muted/40 transition-colors">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={attachPdf}
                        onChange={(e) => setAttachPdf(e.target.checked)}
                        className="rounded border-border text-emerald-600 focus:ring-emerald-500"
                      />
                      <FileText className="w-4 h-4 text-rose-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          Attach PDF Document ({payload.pdfFileName || payload.refNumber || 'Document'}.pdf)
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {isWaConnected
                            ? `Auto-generates crisp ${payload.paperSize || 'A4'} PDF and sends directly in chat`
                            : 'Auto-PDF upload activates once WhatsApp QR is linked; click "Save PDF" below if using wa.me'}
                        </div>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={exportingPdf}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        void handleSavePdfLocal();
                      }}
                      className="h-7 px-2.5 text-[11px] gap-1 shrink-0"
                    >
                      {exportingPdf ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                      Save PDF
                    </Button>
                  </label>
                )}

                {effectiveUpi && (
                  <div className="p-2.5 rounded-lg border border-border bg-muted/20 space-y-1.5">
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeUpi}
                        onChange={(e) => setIncludeUpi(e.target.checked)}
                        className="rounded border-border text-emerald-600 focus:ring-emerald-500"
                      />
                      <Wallet className="w-4 h-4 text-primary shrink-0" />
                      <div className="text-xs">
                        <span className="font-semibold">Include UPI Pay Details</span>{' '}
                        <span className="font-mono text-[11px] text-muted-foreground">({effectiveUpi})</span>
                      </div>
                    </label>
                    {(!hasPdfCapability || !attachPdf) && isWaConnected && (
                      <label className="flex items-center gap-2.5 pl-6 cursor-pointer text-[11px] text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={attachUpiQrImage}
                          onChange={(e) => setAttachUpiQrImage(e.target.checked)}
                          className="rounded border-border text-emerald-600 focus:ring-emerald-500"
                        />
                        Attach Scannable UPI QR Code PNG Image
                      </label>
                    )}
                  </div>
                )}
              </div>
            </div>

            {feedback && (
              <div
                className={`p-3 rounded-lg border text-xs flex items-start gap-2 min-w-0 max-w-full max-h-36 overflow-y-auto ${
                  feedback.kind === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : feedback.kind === 'error'
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                    : 'bg-blue-500/10 border-brand-500/30 text-blue-700 dark:text-blue-300'
                }`}
              >
                {feedback.kind === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                  {feedback.text}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-border bg-muted/30 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-muted-foreground">
            {isWaConnected
              ? 'WhatsApp Web session active — messages & PDFs are dispatched automatically and logged in Marketing History.'
              : 'WhatsApp QR not linked yet — sends via WhatsApp Web / wa.me or link QR in 1 click for automatic PDF delivery.'}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sending}
              onClick={closeWhatsAppShare}
              className="h-9 px-3.5 text-xs"
            >
              Cancel
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sending}
              onClick={() => {
                void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
                  invoiceNumber: payload.refNumber || payload.title || 'Document',
                  docLabel: payload.documentType === 'POS_RECEIPT' ? 'POS Receipt' : 'Invoice',
                  companyName: activeCompany?.name || 'My Business',
                  invoiceDate: payload.date,
                  totalAmount: payload.amount,
                  balanceDue: payload.balanceDue,
                  partyId: payload.defaultPartyId || null,
                  customerName: payload.defaultPartyName || 'Customer',
                  pdfHtml: payload.pdfHtml,
                  pdfHtmlBuilder: payload.pdfHtmlBuilder,
                  pdfFileName: payload.pdfFileName || payload.refNumber || 'Document',
                  paperSize: payload.paperSize || 'A4',
                  isThermal: Boolean(payload.isThermal),
                });
              }}
              className="h-9 px-3 gap-1.5 text-xs border-rose-500/40 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              title="Email PDF directly via Gmail or SMTP"
            >
              <Mail className="w-3.5 h-3.5" />
              Send Email
            </Button>

            {isWaConnected && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={sending}
                onClick={() => void handleSend(true)}
                className="h-9 px-3 gap-1.5 text-xs"
                title="Open in browser/desktop wa.me link instead"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open wa.me
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              disabled={sending}
              onClick={() => void handleSend(false)}
              className="h-9 px-4 gap-2 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
            >
              {sending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Sending...
                </>
              ) : isWaConnected ? (
                <>
                  <Send className="w-3.5 h-3.5" />
                  {attachPdf && hasPdfCapability
                    ? `Send PDF on WhatsApp${recipients.length > 1 ? ` (${recipients.length})` : ''}`
                    : `Send via WhatsApp${recipients.length > 1 ? ` (${recipients.length})` : ''}`}
                </>
              ) : (
                <>
                  <ExternalLink className="w-3.5 h-3.5" />
                  Share via WhatsApp Web (wa.me)
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
