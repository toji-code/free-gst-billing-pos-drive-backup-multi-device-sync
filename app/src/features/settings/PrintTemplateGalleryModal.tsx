import React from 'react';
import { Check, Receipt, Printer } from 'lucide-react';
import { Modal } from '../../components/ui/modal';
import {
  ACCENT_PRESETS,
  REGULAR_TEMPLATES,
  THERMAL_TEMPLATES,
  normalizeTemplateId,
} from '../../services/print-templates/types';

export interface PrintTemplateOption {
  id: string;
  name: string;
  subtitle: string;
  tags: string[];
  defaultAccent?: string;
}

export const ORIGINAL_THERMAL_TEMPLATES: PrintTemplateOption[] = THERMAL_TEMPLATES.map((t) => ({
  id: t.id,
  name: t.name,
  subtitle: t.description,
  tags: t.tags,
  defaultAccent: t.defaultAccent,
}));

export const ORIGINAL_REGULAR_TEMPLATES: PrintTemplateOption[] = REGULAR_TEMPLATES.map((t) => ({
  id: t.id,
  name: t.name,
  subtitle: t.description,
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
  accentColor?: string;
  onAccentChange?: (hex: string) => void;
  onSelect: (templateId: string) => void;
  onClose: () => void;
}

const ThermalMiniPreview: React.FC<{ id: string }> = ({ id }) => {
  const canonical = normalizeTemplateId(id, 'thermal');

  if (canonical === 'thermal_bold_header') {
    return (
      <div data-preview-template="thermal_bold_header" className="mx-auto w-32 rounded-md border border-slate-300 bg-white overflow-hidden text-[6.5px] leading-tight text-black shadow-xs">
        <div className="bg-black text-white text-center py-1.5 px-1">
          <div className="font-black text-[8px] tracking-wide">BAGI STORES</div>
          <div className="text-[5.5px] opacity-80">Ph: 9876543210</div>
        </div>
        <div className="p-1.5 space-y-1">
          <div className="text-center"><span className="border border-black rounded-full px-2 py-0.5 font-black text-[5.5px]">BILL #INV-042</span></div>
          <div className="border-y-2 border-black py-0.5 space-y-0.5 font-semibold">
            <div className="flex justify-between"><span>Basmati 5kg</span><span>1,120</span></div>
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
      <div data-preview-template="thermal_compact" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-2 text-[6.5px] leading-tight text-black shadow-xs">
        <div className="text-center font-bold text-[7.5px]">BAGI STORES</div>
        <div className="text-center text-[5.5px] font-semibold">Retail Invoice</div>
        <div className="border-t border-dashed border-black my-1" />
        <div className="flex justify-between font-bold text-[5.5px]"><span>Item</span><span>Qty</span><span>Amt</span></div>
        <div className="flex justify-between"><span>Rice 5kg</span><span>2</span><span>1,120</span></div>
        <div className="flex justify-between"><span>Oil 1L</span><span>1</span><span>165</span></div>
        <div className="border-y border-black my-1 py-0.5 flex justify-between font-black text-[7px]"><span>TOTAL</span><span>₹1,285</span></div>
        <div className="flex justify-between text-[5.5px]"><span>Cash Tendered</span><span>₹1,500</span></div>
        <div className="flex justify-between text-[5.5px]"><span>Change Return</span><span>₹215</span></div>
      </div>
    );
  }

  if (canonical === 'thermal_minimal') {
    return (
      <div data-preview-template="thermal_minimal" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-2.5 text-[6.5px] leading-snug text-slate-900 shadow-xs">
        <div className="text-center font-semibold tracking-[0.18em] text-[7px] uppercase">BAGI STORES</div>
        <div className="text-center text-[5px] text-slate-500">Main Road • City</div>
        <div className="border-t border-dotted border-slate-400 my-1.5" />
        <div className="space-y-0.5">
          <div className="flex justify-between"><span>1  Rice 5kg</span><span>1,120</span></div>
          <div className="flex justify-between"><span>2  Oil 1L</span><span>165</span></div>
        </div>
        <div className="border-t border-dotted border-slate-400 my-1.5" />
        <div className="flex justify-between font-bold"><span>Total (3)</span><span>₹1,285</span></div>
        <div className="text-right text-[5px] text-slate-500 mt-0.5">CGST 2.5%: 26.67</div>
      </div>
    );
  }

  if (canonical === 'thermal_ascii_matrix') {
    return (
      <div data-preview-template="thermal_ascii_matrix" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-2 text-[6px] leading-tight text-black font-mono shadow-xs">
        <div className="text-center font-bold">BAGI STORES</div>
        <div className="text-center">=== BILLED TO ===</div>
        <div>Name: Walk-in</div>
        <div className="border-y border-black my-0.5 py-0.5">
          <div className="flex justify-between"><span>Rice 5kg</span><span>1120</span></div>
          <div className="flex justify-between"><span>+5% GST</span><span>165</span></div>
        </div>
        <div className="text-center">==== SUMMARY ====</div>
        <div className="flex justify-between font-black border-b border-double border-black"><span>TOTAL:</span><span>1285.00</span></div>
      </div>
    );
  }

  if (canonical === 'thermal_supermarket_card') {
    return (
      <div data-preview-template="thermal_supermarket_card" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-1.5 text-[6px] leading-tight text-black shadow-xs space-y-1">
        <div className="text-center">
          <div className="mx-auto w-6 h-6 rounded border-2 border-black flex items-center justify-center font-black text-[7.5px]">BG</div>
          <div className="font-black text-[7px] mt-0.5">BAGI STORES</div>
        </div>
        <div className="border border-black rounded px-1 py-0.5 flex justify-between text-[5px]">
          <span><b>#042</b></span><span>UNPAID</span>
        </div>
        <div className="bg-slate-100 rounded px-1 py-0.5 text-[5px]"><b>To:</b> Walk-in</div>
        <div className="bg-slate-200 px-1 py-0.5 font-bold flex justify-between"><span>Item</span><span>Amt</span></div>
        <div className="px-1 flex justify-between"><span>Rice <s className="text-slate-400">650</s></span><span><b>1,120</b></span></div>
        <div className="border border-black rounded px-1 py-0.5 text-center font-bold text-[5.5px]">Savings: ₹160.00</div>
      </div>
    );
  }

  if (canonical === 'thermal_gst_pro_boxed') {
    return (
      <div data-preview-template="thermal_gst_pro_boxed" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-1.5 text-[6px] leading-tight text-black shadow-xs">
        <div className="flex justify-between text-[4.5px] font-bold"><span>ORIGINAL</span><span>TAX INVOICE</span></div>
        <div className="text-center font-black text-[7.5px] mt-0.5">BAGI STORES</div>
        <div className="text-center text-[5px]">GSTIN: 29AKT...1ZT</div>
        <div className="border-t border-dashed border-black my-1" />
        <div className="text-[5px]"><b>BILL TO:</b> Walk-in | POS: KA</div>
        <div className="border-t border-dashed border-black my-1" />
        <div className="flex justify-between"><span>1 Rice 5kg</span><span>1,120</span></div>
        <div className="flex justify-between"><span>2 Oil 1L</span><span>165</span></div>
        <div className="border-[1.5px] border-black p-1 mt-1 space-y-0.5">
          <div className="flex justify-between font-black text-[6.5px]"><span>Total</span><span>₹1,285</span></div>
          <div className="flex justify-between text-[5px]"><span>Balance</span><span>₹1,285</span></div>
        </div>
      </div>
    );
  }

  // Default: thermal_gst_detailed
  return (
    <div data-preview-template="thermal_gst_detailed" className="mx-auto w-32 rounded-md border border-slate-300 bg-white p-2 text-[6px] leading-tight text-black shadow-xs">
      <div className="text-center font-black text-[7.5px]">BAGI STORES</div>
      <div className="text-center text-[5px]">GSTIN: 29AKT...1ZT</div>
      <div className="border-t border-dashed border-black my-1" />
      <div className="flex justify-between text-[5px]"><span>Bill: INV-042</span><span>Mode: Cash</span></div>
      <div className="border-t border-dashed border-black my-1" />
      <div className="flex justify-between"><span>1. Rice 5kg</span><span>1,120</span></div>
      <div className="flex justify-between text-[4.8px] text-slate-600"><span>MRP: 650</span><span>HSN: 1006</span></div>
      <div className="flex justify-between"><span>2. Oil 1L</span><span>165</span></div>
      <div className="border-t border-black mt-1 pt-0.5 flex justify-between font-black text-[7px]"><span>TOTAL</span><span>₹1,285</span></div>
      <div className="border border-dashed border-black text-center text-[5px] font-bold mt-1 py-0.5">YOU SAVED ₹160</div>
    </div>
  );
};

const RegularMiniPreview: React.FC<{ id: string; accent?: string }> = ({ id, accent }) => {
  const canonical = normalizeTemplateId(id, 'regular');
  const col = accent || '#1e3a5f';

  if (canonical === 'regular_crimson_retail') {
    return (
      <div data-preview-template="regular_crimson_retail" className="mx-auto w-32 h-36 rounded-md border border-slate-300 bg-white overflow-hidden text-[5.5px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="p-1.5 flex justify-between border-b border-slate-300">
          <div><div className="font-black text-[7px]" style={{ color: '#dc2626' }}>BAGI STORES</div><div className="text-[4.5px] text-slate-500">GSTIN: 29AKT...</div></div>
          <div className="text-right font-bold text-[5px]">TAX INVOICE</div>
        </div>
        <div className="bg-red-600 text-white px-1.5 py-0.5 flex justify-between font-bold text-[4.8px]"><span>S.No Item</span><span>Amount</span></div>
        <div className="p-1.5 space-y-1 flex-1">
          <div className="flex justify-between border-b border-slate-200 pb-0.5"><span>Basmati Rice</span><span>₹1,120</span></div>
          <div className="flex justify-between border-b border-slate-200 pb-0.5"><span>Sunflower Oil</span><span>₹165</span></div>
        </div>
        <div className="bg-red-50 border-t border-red-600 px-1.5 py-1 flex justify-between font-black text-red-700"><span>TOTAL</span><span>₹1,485</span></div>
        <div className="grid grid-cols-4 border-t border-slate-300 text-[4px] text-center py-0.5 bg-slate-50">
          <span>Recd</span><span>Bal</span><span>Prev</span><span>Curr</span>
        </div>
      </div>
    );
  }

  if (canonical === 'regular_corporate_teal') {
    return (
      <div data-preview-template="regular_corporate_teal" className="mx-auto w-32 h-36 rounded-md border border-slate-400 bg-white overflow-hidden text-[5.5px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="p-1.5 border-b border-slate-800">
          <div className="font-black text-[7px] text-slate-900">BAGI STORES</div>
          <div className="inline-block bg-teal-700 text-white text-[4.2px] px-1 py-0.5 mt-0.5 font-semibold">Industrial Supply</div>
        </div>
        <div className="grid grid-cols-3 border-b border-slate-700 text-[4.3px] divide-x divide-slate-400 p-0.5 bg-slate-50">
          <div className="px-0.5">M/S Buyer</div><div className="px-0.5">E-Way #</div><div className="px-0.5">Date</div>
        </div>
        <div className="flex-1 p-1">
          <div className="bg-teal-50 border border-slate-400 text-[4.5px] px-1 py-0.5 font-bold flex justify-between"><span>Product</span><span>Tax+Amt</span></div>
          <div className="border-x border-b border-slate-300 text-[4.5px] px-1 py-0.5 flex justify-between"><span>Rice 5kg</span><span>1,120</span></div>
          <div className="border-x border-b border-slate-300 text-[4.5px] px-1 py-0.5 flex justify-between"><span>Oil 1L</span><span>165</span></div>
        </div>
        <div className="border-t-2 border-teal-700 px-1.5 py-1 flex justify-between font-black text-teal-800"><span>After Tax</span><span>₹1,485</span></div>
      </div>
    );
  }

  if (canonical === 'regular_tally_einvoice') {
    return (
      <div data-preview-template="regular_tally_einvoice" className="mx-auto w-32 h-36 rounded-md border border-black bg-white overflow-hidden text-[5px] leading-tight text-black shadow-xs flex flex-col">
        <div className="p-1 flex justify-between items-center border-b border-black">
          <div className="space-y-0.5"><div className="font-bold">e-Invoice</div><div className="text-[4px]">IRN: 84a9...c21</div></div>
          <div className="w-6 h-6 border border-black bg-[repeating-conic-gradient(#000_0%_25%,#fff_0%_50%)] bg-[length:4px_4px]" />
        </div>
        <div className="grid grid-cols-2 border-b border-black divide-x divide-black text-[4.2px] p-0.5 flex-none">
          <div className="px-0.5"><b>Buyer</b><br />Walk-in</div><div className="px-0.5"><b>Inv No</b><br />INV-042</div>
        </div>
        <div className="flex-1 p-1 space-y-0.5">
          <div className="flex justify-between font-bold border-b border-black"><span>Description</span><span>Amt</span></div>
          <div className="flex justify-between"><span>1 Rice 5kg</span><span>1,120</span></div>
          <div className="flex justify-between text-[4.2px] italic pl-2"><span>CGST / SGST</span><span>53.34</span></div>
        </div>
        <div className="border-t border-black p-1 flex justify-between font-black"><span>Total</span><span>₹1,485</span></div>
      </div>
    );
  }

  if (canonical === 'regular_wave_premium') {
    return (
      <div data-preview-template="regular_wave_premium" className="mx-auto w-32 h-36 rounded-md border border-slate-300 bg-white overflow-hidden text-[5px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="relative bg-slate-900 text-white p-2 pb-3">
          <div className="font-black text-[7px]">BAGI STORES</div>
          <div className="text-[4.5px] opacity-75">TAX INVOICE</div>
          <svg viewBox="0 0 120 14" className="absolute bottom-0 left-0 w-full h-3"><path d="M0,14 C40,0 80,14 120,2 L120,14 Z" fill="#be123c" /></svg>
        </div>
        <div className="p-1.5 space-y-1 flex-1">
          <div className="flex justify-between border-b border-rose-200 pb-0.5"><span>Rice 5kg</span><span>1,120</span></div>
          <div className="flex justify-between border-b border-rose-200 pb-0.5"><span>Oil 1L</span><span>165</span></div>
        </div>
        <div className="m-1.5 rounded bg-rose-700 text-white px-1.5 py-0.5 flex justify-between font-black"><span>TOTAL</span><span>₹1,485</span></div>
      </div>
    );
  }

  if (canonical === 'regular_sky_executive') {
    return (
      <div data-preview-template="regular_sky_executive" className="mx-auto w-32 h-36 rounded-md border border-sky-300 bg-white overflow-hidden text-[5px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="bg-sky-600 text-white px-2 py-1.5 flex justify-between items-center">
          <span className="font-black text-[6.5px]">BAGI STORES</span>
          <span className="text-[4.5px] bg-white/20 rounded px-1">TAX</span>
        </div>
        <div className="bg-sky-50 border-b border-sky-200 px-1.5 py-0.5 flex justify-between text-[4.3px]"><span>Vehicle: KA22</span><span>RCM: No</span></div>
        <div className="p-1.5 flex-1 space-y-1">
          <div className="flex justify-between border-b border-sky-100 pb-0.5"><span>Rice 5kg</span><span>1,120</span></div>
          <div className="flex justify-between border-b border-sky-100 pb-0.5"><span>Oil 1L</span><span>165</span></div>
        </div>
        <div className="bg-sky-100 border-t border-sky-400 px-1.5 py-1 flex justify-between font-black text-sky-900"><span>Grand Total</span><span>₹1,485</span></div>
      </div>
    );
  }

  if (canonical === 'regular_blueprint_grid') {
    return (
      <div data-preview-template="regular_blueprint_grid" className="mx-auto w-32 h-36 rounded-md border-2 border-blue-600 bg-blue-50/40 overflow-hidden text-[5px] leading-tight text-slate-900 shadow-xs flex flex-col p-1">
        <div className="text-center border-b border-blue-600 pb-1">
          <div className="font-black text-[6.5px] text-blue-800">BAGI STORES</div>
          <div className="text-[4.2px] text-blue-600">BILL OF SUPPLY</div>
        </div>
        <div className="flex-1 grid grid-cols-3 border-x border-blue-400 mt-1 divide-x divide-blue-300 text-[4.3px]">
          <div className="p-0.5 font-semibold">Item<br />Rice<br />Oil</div>
          <div className="p-0.5 text-center">Qty<br />2<br />1</div>
          <div className="p-0.5 text-right">Amt<br />1,120<br />165</div>
        </div>
        <div className="border border-blue-600 bg-white px-1 py-0.5 flex justify-between font-black text-blue-800"><span>Total</span><span>₹1,485</span></div>
      </div>
    );
  }

  if (canonical === 'regular_modern_garments') {
    return (
      <div data-preview-template="regular_modern_garments" className="mx-auto w-32 h-36 rounded-md border border-blue-300 bg-white overflow-hidden text-[5px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="p-1.5 flex justify-between items-center border-b-2 border-blue-700">
          <div><div className="font-black text-[6.5px] text-blue-700">BAGI STORES</div><span className="bg-blue-100 text-blue-800 text-[4px] px-1 rounded font-bold">RETAIL</span></div>
          <span className="text-[4.5px] font-bold">INV-042</span>
        </div>
        <div className="p-1.5 flex-1 space-y-0.5">
          <div className="grid grid-cols-4 font-bold text-[4.2px] bg-blue-50 p-0.5"><span>Item</span><span>MRP</span><span>Disc</span><span className="text-right">Net</span></div>
          <div className="grid grid-cols-4 text-[4.4px] p-0.5"><span>Rice</span><span>650</span><span>40</span><span className="text-right">1,120</span></div>
          <div className="grid grid-cols-4 text-[4.4px] p-0.5"><span>Oil</span><span>185</span><span>—</span><span className="text-right">165</span></div>
        </div>
        <div className="m-1.5 rounded bg-blue-700 text-white px-1.5 py-0.5 flex justify-between font-black"><span>PAYABLE</span><span>₹1,485</span></div>
      </div>
    );
  }

  if (canonical === 'regular_mono_laser') {
    return (
      <div data-preview-template="regular_mono_laser" className="mx-auto w-32 h-36 rounded-md border border-slate-500 bg-white overflow-hidden text-[5px] leading-tight text-black shadow-xs flex flex-col p-1.5">
        <div className="flex justify-between border-b border-black pb-1">
          <span className="font-bold text-[6.5px]">BAGI STORES</span>
          <span className="text-[4.5px]">B&amp;W LASER</span>
        </div>
        <div className="text-[4.3px] text-slate-600 py-0.5">Customer: Walk-in • 29 Dec</div>
        <div className="flex-1 border-y border-black py-1 space-y-0.5">
          <div className="flex justify-between"><span>1. Basmati Rice</span><span>1,120.00</span></div>
          <div className="flex justify-between"><span>2. Sunflower Oil</span><span>165.00</span></div>
        </div>
        <div className="pt-1 flex justify-between font-bold text-[6px]"><span>TOTAL</span><span>₹1,485.00</span></div>
      </div>
    );
  }

  if (canonical === 'regular_compact_a5') {
    return (
      <div data-preview-template="regular_compact_a5" className="mx-auto w-36 h-24 rounded-md border border-slate-500 bg-white overflow-hidden text-[5px] leading-tight text-slate-900 shadow-xs flex flex-col">
        <div className="bg-slate-700 text-white px-1.5 py-1 flex justify-between items-center">
          <span className="font-black text-[6px]">BAGI STORES</span>
          <span className="text-[4.2px] bg-white/20 px-1 rounded">A5 HALF</span>
        </div>
        <div className="p-1 flex-1 space-y-0.5">
          <div className="flex justify-between border-b border-slate-200"><span>Rice 5kg</span><span>1,120</span></div>
          <div className="flex justify-between border-b border-slate-200"><span>Oil 1L</span><span>165</span></div>
        </div>
        <div className="bg-slate-100 border-t border-slate-400 px-1.5 py-0.5 flex justify-between font-black"><span>TOTAL</span><span>₹1,485</span></div>
      </div>
    );
  }

  // Default: regular_classic_gst
  return (
    <div data-preview-template="regular_classic_gst" className="mx-auto w-32 h-36 rounded-md border-2 bg-white overflow-hidden text-[5px] leading-tight text-slate-900 shadow-xs flex flex-col" style={{ borderColor: col }}>
      <div className="px-1.5 py-1.5 flex justify-between items-center border-b" style={{ borderColor: col, background: '#f8fafc' }}>
        <span className="font-black text-[6.5px]" style={{ color: col }}>BAGI STORES</span>
        <span className="text-[4.5px] font-bold" style={{ color: col }}>TAX INVOICE</span>
      </div>
      <div className="grid grid-cols-2 border-b border-slate-300 divide-x divide-slate-300 text-[4.2px] p-0.5">
        <div className="px-0.5"><b>Bill To</b><br />Walk-in</div><div className="px-0.5"><b>INV-042</b><br />29 Dec</div>
      </div>
      <div className="flex-1 p-1">
        <div className="border border-slate-300 text-[4.5px]">
          <div className="bg-slate-100 border-b border-slate-300 px-1 py-0.5 font-bold flex justify-between"><span>Item</span><span>HSN</span><span>Amt</span></div>
          <div className="border-b border-slate-200 px-1 py-0.5 flex justify-between"><span>Rice</span><span>1006</span><span>1,120</span></div>
          <div className="px-1 py-0.5 flex justify-between"><span>Oil</span><span>1512</span><span>165</span></div>
        </div>
      </div>
      <div className="border-t border-slate-300 px-1.5 py-1 flex justify-between font-black" style={{ color: col }}><span>Grand Total</span><span>₹1,485</span></div>
    </div>
  );
};

export const PrintTemplateGalleryModal: React.FC<PrintTemplateGalleryModalProps> = ({
  isOpen,
  mode,
  selectedTemplateId,
  accentColor,
  onAccentChange,
  onSelect,
  onClose,
}) => {
  const templates = mode === 'thermal' ? ORIGINAL_THERMAL_TEMPLATES : ORIGINAL_REGULAR_TEMPLATES;
  const normalizedSelected = normalizeTemplateId(selectedTemplateId, mode);
  const activeAccent = accentColor || '#dc2626';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === 'thermal' ? 'Select Thermal Receipt Template' : 'Select Regular Invoice Template'}
      description={
        mode === 'thermal'
          ? 'Choose a crisp high-contrast #000000 layout for 58mm / 80mm thermal receipts.'
          : 'Choose a clean A4 / A5 layout and customize its accent color (Crimson default).'
      }
      maxWidth="4xl"
    >
      {mode === 'regular' && (
        <div className="mb-3 rounded-xl border border-border bg-secondary/30 p-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mr-1">
            Template Color
          </span>
          {ACCENT_PRESETS.map((preset) => {
            const hex = preset.hex || '#dc2626';
            const isPicked = activeAccent.toLowerCase() === hex.toLowerCase();
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.label}
                onClick={() => onAccentChange?.(hex)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                  isPicked
                    ? 'border-foreground bg-card ring-2 ring-primary/30 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground hover:border-primary/40'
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
          <label className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-semibold cursor-pointer hover:border-primary/40">
            <input
              type="color"
              value={activeAccent}
              onChange={(e) => onAccentChange?.(e.target.value)}
              className="w-4 h-4 rounded-full cursor-pointer border-0 p-0 bg-transparent"
            />
            <span>Custom</span>
          </label>
        </div>
      )}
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
              <div className="flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800/60 py-3.5 px-2 min-h-[168px]">
                {mode === 'thermal' ? (
                  <ThermalMiniPreview id={tpl.id} />
                ) : (
                  <RegularMiniPreview id={tpl.id} accent={activeAccent} />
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
