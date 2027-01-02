import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RegularInvoiceTemplate } from '../components/print/RegularInvoiceTemplate';
import { usePrintStore } from '../store/print.store';
import { useCompanyStore } from '../store/company.store';
import { useBankingStore } from '../store/banking.store';
import { usePartyStore } from '../store/party.store';
import { useItemStore } from '../store/item.store';
import { PrintConfig } from '../types/print';
import { CompanyMeta } from '../types/company';
import { SalesTransaction, TXN_TYPE_SALE_INVOICE } from '../types/transaction';
import { TXN_TYPE_PURCHASE_BILL } from '../types/purchase';
import { buildPrintableHtmlDocument, resolveEffectiveUpi } from './print-calculations';
import { generateQrDataUrl, generateUpiUrl } from './upi-qr';

export interface BuildInvoiceAttachmentHtmlParams {
  kind?: 'sale' | 'purchase';
  transaction: any;
  companyName: string;
  companyPhone?: string;
  companyGstin?: string;
  companyAddress?: string;
  companyState?: string;
  upiId?: string;
  logoDataUrl?: string | null;
}

/**
 * Renders the exact same A4 GST Tax Invoice template (`RegularInvoiceTemplate` +
 * `buildPrintableHtmlDocument`) used by Print Preview, unifying WhatsApp PDF sharing
 * and 1-Click Email Invoice dispatch with zero stripped-down fallbacks.
 */
export async function renderProfessionalInvoicePdfHtml(
  params: BuildInvoiceAttachmentHtmlParams
): Promise<string> {
  const printState = usePrintStore.getState();
  if (!printState.loaded) {
    await printState.loadConfig().catch(() => undefined);
  }
  const bankingState = useBankingStore.getState();
  if (bankingState.accounts.length === 0) {
    await bankingState.loadAccounts().catch(() => undefined);
  }
  const partyState = usePartyStore.getState();
  if (partyState.parties.length === 0) {
    await partyState.loadParties().catch(() => undefined);
  }
  const itemState = useItemStore.getState();
  if (itemState.items.length === 0) {
    await itemState.loadItems().catch(() => undefined);
  }

  const baseConfig: PrintConfig = usePrintStore.getState().config;
  const activeCompany = useCompanyStore.getState().activeCompany;
  const bankAccounts = useBankingStore.getState().accounts;
  const parties = usePartyStore.getState().parties;
  const catalogItems = useItemStore.getState().items;

  const rawTxn = params.transaction || {};
  const inferredKind: 'sale' | 'purchase' =
    params.kind ||
    (rawTxn.supplier_name || rawTxn.txn_type === TXN_TYPE_PURCHASE_BILL || rawTxn.txn_type === 28 || rawTxn.txn_type === 23
      ? 'purchase'
      : 'sale');

  const resolvedCompany: CompanyMeta = {
    ...(activeCompany || ({} as any)),
    id: activeCompany?.id || 'default',
    name: params.companyName || activeCompany?.name || 'My Business Enterprise',
    phone: params.companyPhone ?? activeCompany?.phone ?? '',
    gstin: params.companyGstin ?? activeCompany?.gstin ?? '',
    address: params.companyAddress ?? (activeCompany as any)?.address ?? '',
    state: params.companyState ?? activeCompany?.state ?? '',
  };

  const effectiveConfig: PrintConfig = {
    ...baseConfig,
    paperSize: baseConfig.paperSize === 'A5' || baseConfig.paperSize === 'Letter' ? baseConfig.paperSize : 'A4',
    logoDataUrl: params.logoDataUrl ?? baseConfig.logoDataUrl ?? (resolvedCompany as any)?.logo_url ?? null,
    upiId: params.upiId || baseConfig.upiId,
  };

  // Enrich party & catalog line-item details identically to UniversalPrintPreviewModal
  const partyMatch =
    (rawTxn.txn_name_id ? parties.find((p) => p.name_id === rawTxn.txn_name_id) : undefined) ||
    parties.find(
      (p) =>
        p.full_name.trim().toLowerCase() ===
        String(rawTxn.customer_name || rawTxn.supplier_name || rawTxn.party_name || '')
          .trim()
          .toLowerCase()
    );

  const itemById = new Map(catalogItems.map((it) => [it.item_id, it]));
  const rawLines: any[] = Array.isArray(rawTxn.line_items) ? rawTxn.line_items : [];
  const normalizedLines = rawLines.map((li: any) => {
    const cat = li.item_id ? itemById.get(li.item_id) : undefined;
    const qty = Number(li.quantity ?? li.lineitem_qty ?? 0);
    const rate = Number(li.priceperunit ?? li.lineitem_price_per_unit ?? 0);
    const total = Number(li.total_amount ?? li.lineitem_total_amount ?? qty * rate);
    const taxAmt = Number(li.lineitem_tax_amount ?? 0);
    const taxableAmt = Number(li.lineitem_taxable_amount ?? Math.max(0, total - taxAmt));
    return {
      ...li,
      item_name: li.item_name || li.lineitem_name || cat?.item_name || 'Item',
      quantity: qty,
      priceperunit: rate,
      discount_amount: Number(li.discount_amount ?? li.lineitem_discount_amount ?? 0),
      discount_percent: Number(li.discount_percent ?? li.lineitem_discount_percent ?? 0),
      lineitem_tax_amount: taxAmt,
      lineitem_taxable_amount: taxableAmt,
      total_amount: total,
      hsn_sac_code: li.hsn_sac_code || li.lineitem_hsn_sac_code || cat?.item_hsn_sac_code || '',
      item_code: li.item_code || cat?.item_code || '',
      mrp:
        li.lineitem_mrp !== null && li.lineitem_mrp !== undefined
          ? Number(li.lineitem_mrp)
          : li.mrp !== null && li.mrp !== undefined
            ? Number(li.mrp)
            : Number(cat?.item_mrp || 0),
      unit_name: li.unit_name || 'PCS',
      tax_rate: Number(li.tax_rate ?? 0),
    };
  });

  const normalizedTxn: any = {
    ...rawTxn,
    txn_id: Number(rawTxn.txn_id || 0),
    txn_type: Number(
      rawTxn.txn_type || (inferredKind === 'purchase' ? TXN_TYPE_PURCHASE_BILL : TXN_TYPE_SALE_INVOICE)
    ),
    txn_sub_type: Number(rawTxn.txn_sub_type || 1),
    txn_date: rawTxn.txn_date || new Date().toISOString().slice(0, 10),
    txn_ref_number_char: rawTxn.txn_ref_number_char || 'Document',
    txn_total_amount: Number(rawTxn.txn_total_amount ?? rawTxn.total_amount ?? 0),
    txn_cash_amount: Math.max(
      Number(rawTxn.txn_cash_amount ?? rawTxn.received_amount ?? 0),
      Math.max(
        0,
        Number(rawTxn.txn_total_amount ?? rawTxn.total_amount ?? 0) -
          Number(rawTxn.txn_balance_amount ?? rawTxn.balance_due ?? 0)
      )
    ),
    txn_balance_amount: Number(rawTxn.txn_balance_amount ?? rawTxn.balance_due ?? 0),
    txn_tax_amount: Number(rawTxn.txn_tax_amount ?? 0),
    txn_discount_amount: Number(rawTxn.txn_discount_amount ?? 0),
    txn_round_off_amount: Number(rawTxn.txn_round_off_amount ?? 0),
    txn_place_of_supply: rawTxn.txn_place_of_supply || rawTxn.place_of_supply || partyMatch?.name_state || resolvedCompany.state || '',
    customer_name: rawTxn.customer_name || rawTxn.party_name || partyMatch?.full_name || 'Walk-in Cash Customer',
    customer_phone: rawTxn.customer_phone || rawTxn.party_phone || partyMatch?.phone_number || '',
    customer_email: rawTxn.customer_email || rawTxn.party_email || partyMatch?.email || '',
    customer_gstin: rawTxn.customer_gstin || rawTxn.party_gstin || partyMatch?.name_gstin_number || '',
    customer_address:
      rawTxn.customer_address || rawTxn.party_address || partyMatch?.address || '',
    supplier_name: rawTxn.supplier_name || rawTxn.party_name || partyMatch?.full_name || 'Cash Supplier',
    supplier_phone: rawTxn.supplier_phone || rawTxn.party_phone || partyMatch?.phone_number || '',
    supplier_gstin: rawTxn.supplier_gstin || rawTxn.party_gstin || partyMatch?.name_gstin_number || '',
    supplier_address:
      rawTxn.supplier_address || rawTxn.party_address || partyMatch?.address || '',
    additional_charges: Array.isArray(rawTxn.additional_charges) ? rawTxn.additional_charges : [],
    line_items: normalizedLines,
  };

  let previousPartyBalance: number | undefined;
  if (partyMatch) {
    const rawBal = Number(partyMatch.amount) || 0;
    const isSaved = Number(normalizedTxn.txn_id) > 0;
    const txnBal = Number(normalizedTxn.txn_balance_amount) || 0;
    previousPartyBalance =
      inferredKind === 'sale'
        ? isSaved
          ? rawBal - txnBal
          : rawBal
        : isSaved
          ? Math.abs(rawBal) - txnBal
          : Math.abs(rawBal);
  }

  // Pre-generate crisp UPI QR code synchronously before static render
  let qrDataUrl = '';
  const resolvedUpi = resolveEffectiveUpi(effectiveConfig, resolvedCompany, bankAccounts);
  const balanceDue = Number(normalizedTxn.txn_balance_amount) || 0;
  const shouldShowQr =
    effectiveConfig.showUpiQr &&
    inferredKind === 'sale' &&
    resolvedUpi.upiId.length > 0 &&
    (!effectiveConfig.upiQrOnlyWhenBalanceDue || balanceDue > 0);

  if (shouldShowQr && resolvedUpi.upiId) {
    try {
      const upiUrl = generateUpiUrl({
        upiId: resolvedUpi.upiId,
        payeeName: resolvedUpi.payeeName,
        amount: balanceDue > 0 ? balanceDue : undefined,
        transactionNote: normalizedTxn.txn_ref_number_char || 'Invoice Payment',
      });
      qrDataUrl = await generateQrDataUrl(upiUrl, { width: 140, margin: 1 });
    } catch {
      qrDataUrl = '';
    }
  }

  const bodyHtml = renderToStaticMarkup(
    <RegularInvoiceTemplate
      kind={inferredKind}
      transaction={normalizedTxn as SalesTransaction}
      config={effectiveConfig}
      company={resolvedCompany}
      bankAccounts={bankAccounts}
      previousPartyBalance={previousPartyBalance}
      preGeneratedQrDataUrl={qrDataUrl}
    />
  );

  return buildPrintableHtmlDocument({
    bodyHtml,
    title: String(normalizedTxn.txn_ref_number_char || 'Invoice'),
    isThermal: false,
    paperSize: effectiveConfig.paperSize,
    orientation: effectiveConfig.orientation || 'portrait',
    marginTopMm: effectiveConfig.marginTopMm ?? 6,
    marginBottomMm: effectiveConfig.marginBottomMm ?? 6,
    marginLeftMm: effectiveConfig.marginLeftMm ?? 6,
    marginRightMm: effectiveConfig.marginRightMm ?? 6,
  });
}
