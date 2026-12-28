import React from 'react';
import { Check, Receipt, Printer } from 'lucide-react';
import { Modal } from '../../components/ui/modal';

export interface PrintTemplateOption {
  id: string;
  name: string;
  subtitle: string;
  tags: string[];
}

export const ORIGINAL_THERMAL_TEMPLATES: PrintTemplateOption[] = [
  {
    id: 'theme3',
    name: 'Compact Retail POS',
    subtitle: 'Tight spacing, item + qty + amt — fast paper-saving slip.',
    tags: ['58mm / 80mm', 'Paper Saver', 'Fast'],
  },
  {
    id: 'theme2',
    name: 'Detailed GST Slip',
    subtitle: 'Shows HSN, MRP, rate, CGST/SGST tax breakup & savings line.',
    tags: ['GST Ready', 'HSN', 'Tax Breakup'],
  },
  {
    id: 'theme4',
    name: 'Bold Storefront',
    subtitle: 'Extra-bold centered header, boxed Grand Total & dashed rules.',
    tags: ['High Contrast', 'Bold Header'],
  },
  {
    id: 'theme1',
    name: 'Minimal Express',
    subtitle: 'Ultra-clean, zero clutter for high-speed counter billing.',
    tags: ['Minimal', 'Express POS'],
  },
];

export const ORIGINAL_REGULAR_TEMPLATES: PrintTemplateOption[] = [
  {
    id: 'tally',
    name: 'Classic GST Tax Invoice',
    subtitle: 'Traditional bordered item grid, HSN summary & bank/UPI block.',
    tags: ['A4', 'GST Grid', 'HSN'],
  },
  {
    id: 'minimal',
    name: 'Modern Minimal',
    subtitle: 'Clean whitespace, subtle accent rule & crisp typography.',
    tags: ['A4', 'Minimal', 'Airy'],
  },
  {
    id: 'distributor-grid',
    name: 'Structured Ledger Grid',
    subtitle: 'Full-width accounting bordered table for wholesale / B2B bills.',
    tags: ['A4', 'B2B', 'Dense'],
  },
  {
    id: 'compact-half',
    name: 'Compact Half-Page (A5)',
    subtitle: 'Space-efficient layout tuned specifically for A5 / half-A4 sheets.',
    tags: ['A5', 'Half-Page'],
  },
  {
    id: 'modern',
    name: 'Executive Summary',
    subtitle: 'Bold header block, prominent balance & clean signature area.',
    tags: ['A4', 'Executive'],
  },
];

export function getTemplateDisplayName(mode: 'thermal' | 'regular', id?: string): string {
  const list = mode === 'thermal' ? ORIGINAL_THERMAL_TEMPLATES : ORIGINAL_REGULAR_TEMPLATES;
  const found = list.find((t) => t.id === id);
  return found ? found.name : list[0].name;
}

interface PrintTemplateGalleryModalProps {
  isOpen: boolean;
  mode: 'thermal' | 'regular';
  selectedTemplateId: string;
  onSelect: (templateId: string) => void;
  onClose: () => void;
}

const ThermalMiniPreview: React.FC<{ id: string }> = ({ id }) => {
  const isBold = id === 'theme4';
  const isDetailed = id === 'theme2';
  const isCompact = id === 'theme3';

  return (
    <div className="mx-auto w-28 rounded-md border border-slate-300 bg-white p-2 text-[7px] leading-tight text-black font-mono shadow-xs">
      <div className={`text-center ${isBold ? 'font-black text-[8.5px] border-b-2 border-black pb-0.5' : 'font-bold text-[8px]'}`}>
        STORE NAME
      </div>
      {isDetailed && <div className="text-center text-[6px]">GSTIN: 29ABCDE1234F1Z5</div>}
      <div className="border-t border-dashed border-black my-1" />
      <div className="flex justify-between">
        <span>Bill: INV-01</span>
        <span>28/12</span>
      </div>
      <div className="border-t border-dashed border-black my-1" />
      <div className="space-y-0.5">
        <div className="flex justify-between">
          <span>Item A {isDetailed ? '(1001)' : ''}</span>
          <span>120.00</span>
        </div>
        <div className="flex justify-between">
          <span>Item B {isDetailed ? '(2104)' : ''}</span>
          <span>80.00</span>
        </div>
      </div>
      {!isCompact && isDetailed && (
        <div className="mt-1 pt-0.5 border-t border-dotted border-black flex justify-between text-[6px]">
          <span>CGST + SGST</span>
          <span>18.00</span>
        </div>
      )}
      <div
        className={`mt-1 pt-0.5 flex justify-between font-black ${
          isBold ? 'border border-black px-1 py-0.5 bg-slate-100' : 'border-t border-black'
        }`}
      >
        <span>TOTAL</span>
        <span>Rs.200</span>
      </div>
    </div>
  );
};

const RegularMiniPreview: React.FC<{ id: string }> = ({ id }) => {
  const isExec = id === 'modern';
  const isGrid = id === 'tally' || id === 'distributor-grid';
  const isHalf = id === 'compact-half';

  return (
    <div
      className={`mx-auto rounded-md border border-slate-300 bg-white text-[6.5px] leading-tight text-slate-900 shadow-xs overflow-hidden ${
        isHalf ? 'w-32 h-24' : 'w-28 h-32'
      }`}
    >
      <div
        className={`px-2 py-1.5 flex justify-between items-center ${
          isExec ? 'bg-slate-900 text-white' : 'border-b-2 border-slate-800 bg-slate-50'
        }`}
      >
        <span className="font-bold tracking-wide">TAX INVOICE</span>
        <span className="text-[6px] opacity-80">INV-01</span>
      </div>
      <div className="p-1.5 space-y-1">
        <div className="flex justify-between text-[5.5px] text-slate-600">
          <span>Customer Name</span>
          <span>Date: 28 Dec</span>
        </div>
        <div className={`${isGrid ? 'border border-slate-400' : 'border-y border-slate-200'}`}>
          <div className={`flex justify-between px-1 py-0.5 font-bold ${isGrid ? 'bg-slate-100 border-b border-slate-400' : ''}`}>
            <span>Item</span>
            <span>Amt</span>
          </div>
          <div className={`flex justify-between px-1 py-0.5 ${isGrid ? 'border-b border-slate-300' : ''}`}>
            <span>Product A</span>
            <span>1,200</span>
          </div>
          <div className="flex justify-between px-1 py-0.5">
            <span>Product B</span>
            <span>800</span>
          </div>
        </div>
        <div className="flex justify-between items-center pt-0.5 font-black text-[7px]">
          <span>Grand Total</span>
          <span>Rs. 2,000.00</span>
        </div>
      </div>
    </div>
  );
};

export const PrintTemplateGalleryModal: React.FC<PrintTemplateGalleryModalProps> = ({
  isOpen,
  mode,
  selectedTemplateId,
  onSelect,
  onClose,
}) => {
  const templates = mode === 'thermal' ? ORIGINAL_THERMAL_TEMPLATES : ORIGINAL_REGULAR_TEMPLATES;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === 'thermal' ? 'Select Thermal Receipt Template' : 'Select Regular Invoice Template'}
      description={
        mode === 'thermal'
          ? 'Choose a crisp high-contrast #000000 layout for 58mm / 80mm thermal receipts.'
          : 'Choose a clean A4 / A5 layout for direct printing and PDF exports.'
      }
      maxWidth="3xl"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 py-1">
        {templates.map((tpl) => {
          const isActive = tpl.id === selectedTemplateId;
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
              <div className="flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800/60 py-3.5 px-2 min-h-[140px]">
                {mode === 'thermal' ? (
                  <ThermalMiniPreview id={tpl.id} />
                ) : (
                  <RegularMiniPreview id={tpl.id} />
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
