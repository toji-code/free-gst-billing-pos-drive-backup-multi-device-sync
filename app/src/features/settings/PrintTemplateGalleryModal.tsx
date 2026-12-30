import React, { useMemo, useState } from 'react';
import { Check, Receipt, Printer } from 'lucide-react';
import { Modal } from '../../components/ui/modal';
import {
  ACCENT_PRESETS,
  REGULAR_TEMPLATES,
  TEMPLATE_CATEGORIES,
  THERMAL_TEMPLATES,
  TemplateCategory,
  getTemplateDefinition,
  normalizeTemplateId,
  resolveTemplateAccent,
} from '../../services/print-templates/types';

export interface PrintTemplateOption {
  id: string;
  name: string;
  subtitle: string;
  category: TemplateCategory;
  structureBadge: string;
  tags: string[];
  defaultAccent?: string;
}

export const ORIGINAL_THERMAL_TEMPLATES: PrintTemplateOption[] = THERMAL_TEMPLATES.map((t) => ({
  id: t.id,
  name: t.name,
  subtitle: t.description,
  category: t.category,
  structureBadge: t.structureBadge,
  tags: t.tags,
  defaultAccent: t.defaultAccent,
}));

export const ORIGINAL_REGULAR_TEMPLATES: PrintTemplateOption[] = REGULAR_TEMPLATES.map((t) => ({
  id: t.id,
  name: t.name,
  subtitle: t.description,
  category: t.category,
  structureBadge: t.structureBadge,
  tags: t.tags,
  defaultAccent: t.defaultAccent,
}));

export function getTemplateDisplayName(mode: 'thermal' | 'regular', id?: string): string {
  const list = mode === 'thermal' ? ORIGINAL_THERMAL_TEMPLATES : ORIGINAL_REGULAR_TEMPLATES;
  const canonical = normalizeTemplateId(id, mode);
  const found = list.find((t) => t.id === canonical || t.id === id);
  return found ? found.name : list[0].name;
}

interface PrintTemplateGalleryModalProps {
  isOpen: boolean;
  mode: 'thermal' | 'regular';
  selectedTemplateId: string;
  companyName?: string;
  accentColor?: string;
  templateColors?: Record<string, string>;
  onAccentChange?: (hex: string) => void;
  onTemplateColorChange?: (templateId: string, hex: string | null) => void;
  onResetAllColors?: () => void;
  onSelect: (templateId: string) => void;
  onClose: () => void;
}

function shortCoName(name?: string): string {
  const clean = String(name || 'YOUR STORE').trim().toUpperCase();
  return clean.length > 14 ? clean.slice(0, 14) : clean;
}

const ThermalMiniPreview: React.FC<{ id: string; coName: string }> = ({ id, coName }) => {
  const canonical = normalizeTemplateId(id, 'thermal');

  if (canonical === 'thermal_bold_header') {
    return (
      <div data-preview-template="thermal_bold_header" className="mx-auto w-32 rounded-md border border-slate-300 bg-white overflow-hidden text-[6.5px] leading-tight text-black shadow-xs">
        <div className="bg-black text-white text-center py-1.5 px-1">
          <div className="font-black text-[7.5px] tracking-wide truncate">{coName}</div>
          <div className="text-[5px] opacity-80">Ph: 9876543210</div>
        </div>
        <div className="p-1.5 space-y-1">
          <div className="text-center"><span className="border border-black rounded-full px-2 py-0.5 font-black text-[5.5px]">BILL #INV-042</span></div>
          <div className="border-y-2 border-black py-0.5 space-y-0.5 font-semibold">
            <div className="flex justify-between"><span>Rice 5kg</span><span>1,120</span></div>
            <div className="flex justify-between"><span>Oil 1L</span><span>165</span></div>
          </div>
          <div className="border-2 border-black px-1 py-0.5 flex justify-between font-black text-[7px]">
            <span>TOTAL</span><span>₹1,285</span>
          </div>
          <div className="bg-black text-white text-center font-bold text-[5.5px] py-0.5">YOU SAVED ₹160</div>
        </div>
      </div>
    );
  }

  if (canonical === 'thermal_compact') {
    return (
      <div data-preview-template="thermal_compact" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-2 text-[6px] leading-tight text-black shadow-xs">
        <div className="text-center font-bold text-[7px] truncate">{coName}</div>
        <div className="text-center text-[5px] font-semibold">Retail Invoice</div>
        <div className="border-t border-dotted border-black my-1" />
        <div className="flex justify-between font-bold text-[5px]"><span>Item</span><span>Qty</span><span>Amt</span></div>
        <div className="flex justify-between"><span>Rice 5kg</span><span>2</span><span>1,120</span></div>
        <div className="flex justify-between"><span>Oil 1L</span><span>1</span><span>165</span></div>
        <div className="border-t border-dotted border-black my-1 pt-0.5 flex justify-between font-black text-[6.8px]"><span>TOTAL</span><span>₹1,285</span></div>
        <div className="flex justify-between text-[5px]"><span>Cash :</span><span>₹1,285</span></div>
        <div className="flex justify-between text-[5px]"><span>Cash tendered:</span><span>₹1,500</span></div>
        <div className="text-right text-[4.6px] font-bold mt-0.5">E &amp; O.E</div>
      </div>
    );
  }

  if (canonical === 'thermal_minimal') {
    return (
      <div data-preview-template="thermal_minimal" className="relative mx-auto w-32 rounded-md border border-slate-300 bg-white overflow-hidden p-2 text-[5.5px] leading-snug text-slate-900 shadow-xs">
        <div className="absolute top-0 left-0 w-0 h-0 border-t-[14px] border-t-sky-600 border-r-[14px] border-r-transparent" />
        <div className="text-center font-bold tracking-[0.12em] text-[6.5px] uppercase truncate">{coName}</div>
        <div className="border-t border-dashed border-black my-1" />
        <div className="grid grid-cols-5 font-bold text-[4.5px] border-b border-dashed border-black pb-0.5">
          <span>SN</span><span className="col-span-2">Item</span><span>Qty</span><span className="text-right">Amt</span>
        </div>
        <div className="space-y-0.5 py-0.5 text-[4.8px]">
          <div className="grid grid-cols-5"><span>1</span><span className="col-span-2">Rice 5kg</span><span>2</span><span className="text-right">1,120</span></div>
          <div className="grid grid-cols-5"><span>2</span><span className="col-span-2">Oil 1L</span><span>1</span><span className="text-right">165</span></div>
        </div>
        <div className="border-t border-dashed border-black my-1" />
        <div className="text-right text-[4.5px] text-slate-600">CGST at 2.5%: 26.67<br />SGST at 2.5%: 26.67</div>
        <div className="border-t border-dashed border-black mt-0.5 pt-0.5 flex justify-between font-black text-[6.5px]"><span>TOTAL</span><span>₹1,285</span></div>
      </div>
    );
  }

  if (canonical === 'thermal_ascii_matrix') {
    return (
      <div data-preview-template="thermal_ascii_matrix" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-1.5 text-[5.4px] leading-tight text-black font-mono shadow-xs">
        <div className="text-center font-bold truncate">{coName}</div>
        <div className="text-center text-[4.6px]">=== BILLED TO ===</div>
        <div className="text-[4.6px]">Name: Walk-in</div>
        <div className="border-y border-dashed border-black my-0.5 py-0.5 text-[4.5px]">
          <div className="flex justify-between font-bold"><span>Items/HSN</span><span>Tax+%</span><span>Tot</span></div>
          <div className="flex justify-between"><span>Rice x2</span><span>+5%</span><span>1120</span></div>
          <div className="flex justify-between"><span>Oil x1</span><span>+5%</span><span>165</span></div>
        </div>
        <div className="text-center text-[4.6px]">=== SUMMARY ===</div>
        <div className="flex justify-between font-black border-b border-dashed border-black"><span>Grand Total:</span><span>1285</span></div>
      </div>
    );
  }

  if (canonical === 'thermal_supermarket_card') {
    const mono = coName.slice(0, 2);
    return (
      <div data-preview-template="thermal_supermarket_card" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-1.5 text-[6px] leading-tight text-black shadow-xs space-y-1">
        <div className="text-center">
          <div className="mx-auto w-6 h-6 rounded border-2 border-black flex items-center justify-center font-black text-[7.5px]">{mono}</div>
          <div className="font-black text-[6.5px] mt-0.5 truncate">{coName}</div>
        </div>
        <div className="border border-black rounded px-1 py-0.5 flex justify-between text-[4.8px]">
          <span><b>#042</b></span><span>UNPAID</span>
        </div>
        <div className="bg-slate-200 px-1 py-0.5 font-bold flex justify-between text-[5px]"><span>Item</span><span>Amt</span></div>
        <div className="px-1 flex justify-between text-[5px]"><span>Rice <s>650</s></span><span><b>1,120</b></span></div>
        <div className="border border-black rounded px-1 py-0.5 text-center font-bold text-[5px]">Savings: ₹160.00</div>
      </div>
    );
  }

  if (canonical === 'thermal_gst_pro_boxed') {
    return (
      <div data-preview-template="thermal_gst_pro_boxed" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-1.5 text-[5.4px] leading-tight text-black shadow-xs">
        <div className="flex justify-between text-[4.2px] font-bold"><span>ORIGINAL</span><span>TAX INV</span></div>
        <div className="text-center font-black text-[7px] truncate">{coName}</div>
        <div className="border-t border-black my-0.5" />
        <div className="text-[4.4px]"><b>1 ALMOND</b><br /><span className="text-slate-600 pl-1">GST 5% HSN: 0802</span><br /><span className="flex justify-between pl-1"><span>1 KG</span><span>904</span><span><b>950</b></span></span></div>
        <div className="border-t border-black mt-0.5 pt-0.5 space-y-0.5 text-[4.6px]">
          <div className="flex justify-between font-black"><span>Total Amount</span><span>₹950</span></div>
          <div className="flex justify-between"><span>Prev. Balance</span><span>₹2,239</span></div>
          <div className="flex justify-between font-bold"><span>Curr. Balance</span><span>₹3,189</span></div>
        </div>
      </div>
    );
  }

  if (canonical === 'thermal_bill_of_supply') {
    return (
      <div data-preview-template="thermal_bill_of_supply" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-2 text-[5.6px] leading-tight text-black shadow-xs">
        <div className="text-center text-[4.5px] font-bold tracking-wider">BILL OF SUPPLY</div>
        <div className="text-center font-black text-[7px] truncate">{coName}</div>
        <div className="border border-dashed border-black text-center text-[3.8px] py-0.5 my-1">Composition dealer — no tax</div>
        <div className="flex justify-between font-bold border-b border-black text-[4.8px]"><span>Item</span><span>Qty</span><span>Amt</span></div>
        <div className="flex justify-between py-0.5"><span>Rice 5kg</span><span>2</span><span>1,120</span></div>
        <div className="border-t border-black mt-1 pt-0.5 flex justify-between font-black text-[6.8px]"><span>TOTAL</span><span>₹1,120</span></div>
      </div>
    );
  }

  // Default: thermal_gst_detailed
  return (
    <div data-preview-template="thermal_gst_detailed" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-2 text-[6px] leading-tight text-black shadow-xs">
      <div className="text-center font-black text-[7px] truncate">{coName}</div>
      <div className="text-center text-[4.8px]">GSTIN: 29AKT...1ZT</div>
      <div className="border-t border-dashed border-black my-1" />
      <div className="flex justify-between text-[4.8px]"><span>Bill: INV-042</span><span>Mode: Cash</span></div>
      <div className="border-t border-dashed border-black my-1" />
      <div className="flex justify-between"><span>1. Rice 5kg</span><span>1,120</span></div>
      <div className="flex justify-between text-[4.6px] text-slate-600"><span>MRP: 650</span><span>HSN: 1006</span></div>
      <div className="flex justify-between"><span>2. Oil 1L</span><span>165</span></div>
      <div className="border-t border-black mt-1 pt-0.5 flex justify-between font-black text-[6.8px]"><span>TOTAL</span><span>₹1,285</span></div>
      <div className="border border-dashed border-black text-center text-[4.8px] font-bold mt-1 py-0.5">YOU SAVED ₹160</div>
    </div>
  );
};

const RegularMiniPreview: React.FC<{ id: string; accent: string; coName: string }> = ({ id, accent, coName }) => {
  const canonical = normalizeTemplateId(id, 'regular');
  const col = accent || '#dc2626';

  if (canonical === 'regular_corporate_teal') {
    return (
      <div data-preview-template="regular_corporate_teal" className="mx-auto w-32 h-36 rounded-md border border-slate-700 bg-white overflow-hidden text-[4.8px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="p-1.5 border-b border-slate-800">
          <div className="font-black text-[6.5px] truncate">{coName}</div>
          <div className="text-white text-[3.8px] px-1 py-0.5 mt-0.5 font-semibold" style={{ background: col }}>Manufacturing &amp; Supply</div>
        </div>
        <div className="grid grid-cols-2 border-b border-slate-600 text-[4px] divide-x divide-slate-500 p-0.5 bg-slate-50">
          <div className="px-0.5">M/S Buyer<br />POS: KA</div><div className="px-0.5">E-Way #<br />Transport</div>
        </div>
        <div className="flex-1 p-1">
          <div className="border border-slate-500 text-[4px] px-1 py-0.5 font-bold flex justify-between bg-slate-50"><span>Product</span><span>Tax%</span><span>Total</span></div>
          <div className="border-x border-b border-slate-300 text-[4px] px-1 py-0.5 flex justify-between"><span>Tool Kit</span><span>18%</span><span>2,991</span></div>
          <div className="border-x border-b border-slate-300 text-[4px] px-1 py-0.5 flex justify-between"><span>Spanner</span><span>18%</span><span>1,499</span></div>
        </div>
        <div className="border-t border-slate-700 px-1.5 py-0.5 flex justify-between text-[4px]"><span>Cust. Sig</span><span className="font-black" style={{ color: col }}>₹4,490</span></div>
      </div>
    );
  }

  if (canonical === 'regular_visual_studio') {
    return (
      <div data-preview-template="regular_visual_studio" className="mx-auto w-32 h-36 rounded-md border border-slate-400 bg-white overflow-hidden text-[4.8px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="p-1.5 flex items-center gap-1 border-b border-slate-300">
          <div className="w-4 h-4 rounded-sm shrink-0" style={{ background: col }} />
          <div className="font-black text-[6.2px] truncate" style={{ color: col }}>{coName}</div>
        </div>
        <div className="flex-1 p-1 space-y-1">
          <div className="flex items-center gap-1 border border-slate-200 p-0.5">
            <div className="w-4 h-4 bg-slate-200 border border-dashed border-slate-400 shrink-0" />
            <div className="flex-1 flex justify-between"><span><b>Frame</b><br /><i className="text-[3.6px]">4x6"</i></span><span>2,950</span></div>
          </div>
          <div className="flex items-center gap-1 border border-slate-200 p-0.5">
            <div className="w-4 h-4 bg-slate-200 border border-dashed border-slate-400 shrink-0" />
            <div className="flex-1 flex justify-between"><span><b>Album</b><br /><i className="text-[3.6px]">HD</i></span><span>1,540</span></div>
          </div>
        </div>
        <div className="border-t-2 px-1.5 py-1 flex justify-between font-black" style={{ borderColor: col, color: col }}><span>After Tax</span><span>₹4,490</span></div>
      </div>
    );
  }

  if (canonical === 'regular_tally_einvoice') {
    return (
      <div data-preview-template="regular_tally_einvoice" className="mx-auto w-32 h-36 rounded-md border border-black bg-white overflow-hidden text-[4.6px] leading-tight text-black shadow-xs flex flex-col">
        <div className="p-1 flex justify-between items-center border-b border-black">
          <div><div className="font-bold">e-Invoice</div><div className="text-[3.6px]">IRN: 84a9...c21</div></div>
          <div className="w-6 h-6 border border-black bg-[repeating-conic-gradient(#000_0%_25%,#fff_0%_50%)] bg-[length:4px_4px]" />
        </div>
        <div className="grid grid-cols-2 border-b border-black divide-x divide-black text-[3.8px] p-0.5">
          <div className="px-0.5"><b>Consignee</b><br />Buyer</div><div className="px-0.5"><b>2×7 Grid</b><br />INV-042</div>
        </div>
        <div className="flex-1 p-1 space-y-0.5">
          <div className="flex justify-between font-bold border-b border-black"><span>Description</span><span>Amt</span></div>
          <div className="flex justify-between"><span>1 Goods</span><span>3,500</span></div>
          <div className="flex justify-between text-[3.8px] italic pl-2"><span>CGST / SGST</span><span>630</span></div>
        </div>
        <div className="border-t border-black p-1 flex justify-between font-black"><span>Total</span><span>₹4,130</span></div>
      </div>
    );
  }

  if (canonical === 'regular_modern_garments') {
    return (
      <div data-preview-template="regular_modern_garments" className="mx-auto w-32 h-36 rounded-md border border-blue-200 bg-white overflow-hidden text-[4.8px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="p-1.5 flex justify-between items-center border-b border-slate-200">
          <div className="font-black text-[6.2px] truncate">{coName}</div>
          <span className="text-[3.8px] px-1 rounded text-white font-bold" style={{ background: col }}>10-COL</span>
        </div>
        <div className="mx-1 mt-1 rounded bg-blue-50 px-1 py-0.5 text-[3.8px] flex justify-between"><span>Bill To: Walk-in</span><span>RCM: No</span></div>
        <div className="p-1 flex-1 space-y-0.5">
          <div className="grid grid-cols-5 text-white px-0.5 py-0.5 text-[3.5px] font-bold" style={{ background: col }}><span>Item</span><span>Sz</span><span>Qty</span><span>MRP</span><span className="text-right">Tax</span></div>
          <div className="grid grid-cols-5 px-0.5 text-[3.8px] border-b border-slate-100"><span>Shirt</span><span>L</span><span>2</span><span>999</span><span className="text-right">12%</span></div>
          <div className="grid grid-cols-5 px-0.5 text-[3.8px] border-b border-slate-100"><span>Jean</span><span>32</span><span>1</span><span>1499</span><span className="text-right">12%</span></div>
        </div>
        <div className="mx-1 mb-1 rounded bg-blue-100 px-1.5 py-0.5 flex justify-between font-black text-[5.2px]" style={{ color: col }}><span>Net Payable</span><span>₹3,497</span></div>
      </div>
    );
  }

  if (canonical === 'regular_sky_executive') {
    return (
      <div data-preview-template="regular_sky_executive" className="mx-auto w-32 h-36 rounded-md border border-sky-400 bg-white overflow-hidden text-[4.8px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="px-1.5 py-1 border-b border-sky-300 flex justify-between items-center">
          <span className="font-black text-[6px] truncate" style={{ color: col }}>{coName}</span>
          <span className="text-[3.8px] bg-sky-100 text-sky-900 rounded px-1">9-COL</span>
        </div>
        <div className="grid grid-cols-2 bg-sky-50 border-b border-sky-200 text-[3.8px] divide-x divide-sky-200 px-1 py-0.5">
          <span>Bill/Ship To</span><span>RCM • Veh #</span>
        </div>
        <div className="p-1 flex-1 space-y-0.5">
          <div className="bg-sky-100 flex justify-between px-0.5 font-bold text-[3.8px]"><span>Desc</span><span>GST</span><span>Total</span></div>
          <div className="flex justify-between px-0.5"><span>Rice 5kg</span><span>5%</span><span>1,120</span></div>
          <div className="flex justify-between px-0.5"><span>Oil 1L</span><span>5%</span><span>165</span></div>
        </div>
        <div className="bg-sky-100 border-t border-sky-400 px-1.5 py-0.5 flex justify-between font-black" style={{ color: col }}><span>SUMMARY</span><span>₹1,285</span></div>
      </div>
    );
  }

  if (canonical === 'regular_rule7_statutory') {
    return (
      <div data-preview-template="regular_rule7_statutory" className="mx-auto w-32 h-36 rounded-md border-[1.5px] border-black bg-white overflow-hidden text-[4.2px] leading-tight text-black shadow-xs flex flex-col">
        <div className="grid grid-cols-3 border-b border-black">
          <div className="border-r border-black p-0.5 flex items-center justify-center text-[3.6px]">LOGO</div>
          <div className="border-r border-black p-0.5 text-center font-black truncate" style={{ color: col }}>{coName}</div>
          <div className="p-0.5 text-[3.2px] font-bold leading-none">Orig ■<br />Dup □<br />Trip □</div>
        </div>
        <div className="bg-indigo-50 border-b border-black text-center font-bold py-0.5 text-[4px]" style={{ color: col }}>Tax Invoice (Rule 7)</div>
        <div className="grid grid-cols-6 border-b border-black text-[3.1px] font-bold bg-indigo-50 text-center divide-x divide-black">
          <span>Desc</span><span>HSN</span><span>Tax</span><span>CG</span><span>SG</span><span>Tot</span>
        </div>
        <div className="flex-1 p-0.5 space-y-0.5 text-[3.4px]">
          <div className="flex justify-between"><span>Item 1</span><span>23000</span><span>27140</span></div>
          <div className="bg-indigo-50 px-0.5 font-semibold">Freight / Ins. / Pack</div>
        </div>
        <div className="border-t border-black px-1 py-0.5 flex justify-between font-black text-[4.5px]"><span>RCM Box</span><span style={{ color: col }}>₹27,140</span></div>
      </div>
    );
  }

  if (canonical === 'regular_simple_retail') {
    return (
      <div data-preview-template="regular_simple_retail" className="mx-auto w-32 h-36 rounded-md border-2 bg-white overflow-hidden text-[4.8px] leading-tight text-slate-900 shadow-xs flex flex-col p-1 font-serif" style={{ borderColor: col }}>
        <div className="text-center border-b pb-0.5" style={{ borderColor: col }}>
          <div className="font-black text-[6.2px] truncate" style={{ color: col }}>{coName}</div>
          <div className="text-[3.8px]">BILL OF SUPPLY</div>
        </div>
        <div className="flex-1 grid grid-cols-4 border-x mt-1 divide-x text-[3.8px]" style={{ borderColor: col }}>
          <div className="col-span-2 p-0.5 font-bold">Item<br /><span className="font-normal">Rice<br />Oil</span></div>
          <div className="p-0.5 text-center">Qty<br />2<br />1</div>
          <div className="p-0.5 text-right">Amt<br />1,120<br />165</div>
        </div>
        <div className="border px-1 py-0.5 flex justify-between font-black" style={{ borderColor: col, color: col }}><span>Total</span><span>₹1,285</span></div>
      </div>
    );
  }

  if (canonical === 'regular_wave_premium') {
    return (
      <div data-preview-template="regular_wave_premium" className="mx-auto w-32 h-36 rounded-md border border-slate-300 bg-white overflow-hidden text-[4.8px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="relative bg-slate-900 text-white p-1.5 pb-3">
          <div className="font-black text-[6.2px] truncate">{coName}</div>
          <svg viewBox="0 0 120 14" className="absolute bottom-0 left-0 w-full h-3"><path d="M0,14 C40,0 80,14 120,2 L120,14 Z" fill={col} /></svg>
        </div>
        <div className="p-1.5 space-y-1 flex-1">
          <div className="flex justify-between border-b border-slate-200 pb-0.5"><span>Rice 5kg</span><span>1,120</span></div>
          <div className="flex justify-between border-b border-slate-200 pb-0.5"><span>Oil 1L</span><span>165</span></div>
        </div>
        <div className="m-1.5 rounded text-white px-1.5 py-0.5 flex justify-between font-black" style={{ background: col }}><span>NET</span><span>₹1,485</span></div>
      </div>
    );
  }

  if (canonical === 'regular_mono_laser') {
    return (
      <div data-preview-template="regular_mono_laser" className="mx-auto w-32 h-36 rounded-md border border-slate-600 bg-white overflow-hidden text-[4.8px] leading-tight text-black shadow-xs flex flex-col p-1.5">
        <div className="flex justify-between border-b border-black pb-1">
          <span className="font-bold text-[6px] truncate">{coName}</span>
          <span className="text-[4px]">B&amp;W</span>
        </div>
        <div className="flex-1 border-b border-black py-1 space-y-0.5">
          <div className="flex justify-between"><span>1. Basmati Rice</span><span>1,120.00</span></div>
          <div className="flex justify-between"><span>2. Sunflower Oil</span><span>165.00</span></div>
        </div>
        <div className="pt-1 flex justify-between font-bold text-[5.8px]"><span>TOTAL</span><span>₹1,485.00</span></div>
      </div>
    );
  }

  if (canonical === 'regular_compact_a5') {
    return (
      <div data-preview-template="regular_compact_a5" className="mx-auto w-36 h-24 rounded-md border border-slate-600 bg-white overflow-hidden text-[4.8px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="text-white px-1.5 py-1 flex justify-between items-center" style={{ background: col }}>
          <span className="font-black text-[5.8px] truncate">{coName}</span>
          <span className="text-[3.8px] bg-white/20 px-1 rounded">A5</span>
        </div>
        <div className="p-1 flex-1 space-y-0.5">
          <div className="flex justify-between border-b border-slate-200"><span>Rice 5kg</span><span>1,120</span></div>
          <div className="flex justify-between border-b border-slate-200"><span>Oil 1L</span><span>165</span></div>
        </div>
        <div className="bg-slate-100 border-t border-slate-400 px-1.5 py-0.5 flex justify-between font-black"><span>TOTAL</span><span>₹1,485</span></div>
      </div>
    );
  }

  // Default: regular_crimson_retail
  return (
    <div data-preview-template="regular_crimson_retail" className="mx-auto w-32 h-36 rounded-md border border-slate-300 bg-white overflow-hidden text-[4.8px] leading-tight text-slate-900 shadow-xs flex flex-col">
      <div className="p-1.5 flex justify-between border-b-2" style={{ borderColor: col }}>
        <div className="font-black text-[6.2px] truncate" style={{ color: col }}>{coName}</div>
        <div className="text-[4px] font-bold">TAX INV</div>
      </div>
      <div className="text-white px-1.5 py-0.5 flex justify-between font-bold text-[4.2px]" style={{ background: col }}><span>S.No Item</span><span>Amount</span></div>
      <div className="p-1.5 space-y-1 flex-1">
        <div className="flex justify-between border-b border-slate-200 pb-0.5"><span>Basmati Rice</span><span>₹1,120</span></div>
        <div className="flex justify-between border-b border-slate-200 pb-0.5"><span>Sunflower Oil</span><span>₹165</span></div>
      </div>
      <div className="grid grid-cols-4 border-t border-slate-300 text-[3.8px] text-center py-0.5 bg-slate-50">
        <span>Recd</span><span>Bal</span><span>Mode</span><span>Qty</span>
      </div>
      <div className="px-1.5 py-1 flex justify-between font-black text-white" style={{ background: col }}><span>TOTAL</span><span>₹1,485</span></div>
    </div>
  );
};

export const PrintTemplateGalleryModal: React.FC<PrintTemplateGalleryModalProps> = ({
  isOpen,
  mode,
  selectedTemplateId,
  companyName,
  accentColor,
  templateColors,
  onAccentChange,
  onTemplateColorChange,
  onResetAllColors,
  onSelect,
  onClose,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'All' | TemplateCategory>('All');
  const allTemplates = mode === 'thermal' ? ORIGINAL_THERMAL_TEMPLATES : ORIGINAL_REGULAR_TEMPLATES;
  const templates = useMemo(
    () => (categoryFilter === 'All' ? allTemplates : allTemplates.filter((t) => t.category === categoryFilter)),
    [allTemplates, categoryFilter]
  );
  const normalizedSelected = normalizeTemplateId(selectedTemplateId, mode);
  const selectedDef = getTemplateDefinition(normalizedSelected, mode);
  const selectedOverride = templateColors?.[normalizedSelected];
  const activeAccent =
    mode === 'regular'
      ? resolveTemplateAccent(normalizedSelected, { templateColors, accentColor }, 'regular')
      : accentColor || '#000000';
  const hasOverrides = Object.keys(templateColors || {}).length > 0;
  const coLabel = shortCoName(companyName);

  const handlePickColor = (hex: string | null) => {
    if (onTemplateColorChange) {
      onTemplateColorChange(normalizedSelected, hex);
    } else if (hex) {
      onAccentChange?.(hex);
    } else {
      onAccentChange?.(selectedDef.defaultAccent);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        mode === 'thermal'
          ? `Thermal Templates (${ORIGINAL_THERMAL_TEMPLATES.length})`
          : `Regular Templates (${ORIGINAL_REGULAR_TEMPLATES.length})`
      }
      description={
        mode === 'thermal'
          ? 'Pick a distinct thermal receipt layout. Applying a template loads its recommended column defaults while keeping your printers, UPI ID & custom notes.'
          : 'Pick a structurally distinct A4 / A5 layout and customize its accent color (Crimson default).'
      }
      maxWidth="4xl"
    >
      <div className="space-y-3 mb-3">
        {/* Category Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(['All', ...TEMPLATE_CATEGORIES] as const).map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground hover:border-primary/40'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {/* Per-Template Color Picker (Regular) — edits only the active template */}
        {mode === 'regular' && (
          <div className="rounded-xl border border-border bg-secondary/30 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Template Color — {selectedDef.shortLabel}
              </span>
              {hasOverrides && onResetAllColors && (
                <button
                  type="button"
                  onClick={onResetAllColors}
                  className="text-[11px] font-semibold text-brand-600 hover:underline"
                >
                  Reset all colors
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                title={`Default (${selectedDef.defaultAccentLabel || selectedDef.defaultAccent})`}
                onClick={() => handlePickColor(null)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                  !selectedOverride
                    ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-500/25 text-brand-700'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground hover:border-brand-500/40'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                  style={{ background: selectedDef.defaultAccent }}
                />
                <span>Default ({selectedDef.defaultAccentLabel || 'Signature'})</span>
              </button>
              {ACCENT_PRESETS.map((preset) => {
                const hex = preset.hex || '#4338ca';
                const isPicked = Boolean(selectedOverride) && selectedOverride!.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.label}
                    onClick={() => handlePickColor(hex)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                      isPicked
                        ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-500/25 text-brand-700'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground hover:border-brand-500/40'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                      style={{ background: hex }}
                    />
                    <span>{preset.label}</span>
                  </button>
                );
              })}
              <label className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-semibold cursor-pointer hover:border-brand-500/40">
                <input
                  type="color"
                  value={activeAccent}
                  onChange={(e) => handlePickColor(e.target.value)}
                  className="w-4 h-4 rounded-full cursor-pointer border-0 p-0 bg-transparent"
                />
                <span>Custom</span>
              </label>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 py-1">
        {templates.map((tpl) => {
          const isActive = tpl.id === normalizedSelected || tpl.id === selectedTemplateId;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                onSelect(tpl.id);
                onClose();
              }}
              className={`group text-left rounded-xl border p-3.5 transition-all flex flex-col gap-3 ${
                isActive
                  ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                  : 'border-border bg-card hover:border-primary/50 hover:bg-secondary/30'
              }`}
            >
              <div className="relative flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800/60 py-3.5 px-2 min-h-[168px]">
                <span className="absolute top-2 right-2 rounded-md bg-white/90 dark:bg-slate-900/90 border border-border px-1.5 py-0.5 text-[9.5px] font-bold text-foreground shadow-xs">
                  {tpl.structureBadge}
                </span>
                {mode === 'thermal' ? (
                  <ThermalMiniPreview id={tpl.id} coName={coLabel} />
                ) : (
                  <RegularMiniPreview
                    id={tpl.id}
                    accent={resolveTemplateAccent(tpl.id, { templateColors }, 'regular')}
                    coName={coLabel}
                  />
                )}
              </div>

              <div className="space-y-1 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    {mode === 'thermal' ? (
                      <Receipt className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <Printer className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    )}
                    <span>{tpl.name}</span>
                  </div>
                  {isActive && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground shrink-0">
                      <Check className="w-3 h-3" />
                      Active
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">{tpl.subtitle}</p>
              </div>

              <div className="flex flex-wrap gap-1 pt-1">
                {tpl.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </Modal>
  );
};
