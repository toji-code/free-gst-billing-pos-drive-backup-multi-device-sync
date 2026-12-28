import React, { useState, useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { X, Printer, Barcode, Copy, Check, Eye } from 'lucide-react';
import { Item } from '../../types/item';
import { useCompanyStore } from '../../store/company.store';
import { Button } from '../../components/ui/button';
import { cn } from '../../components/ui/button';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';
import { dispatchPrint } from '../../services/print-dispatcher';

interface BarcodeLabelModalProps {
  item: Item | null;
  isOpen: boolean;
  onClose: () => void;
}

export const BarcodeLabelModal: React.FC<BarcodeLabelModalProps> = ({ item, isOpen, onClose }) => {
  useActiveCurrencySymbol();
  useEscapeKeyDismiss(Boolean(isOpen && item), onClose);
  const { activeCompany } = useCompanyStore();
  const [layout, setLayout] = useState<'thermal' | 'a4-24' | 'a4-40'>('thermal');
  const [copies, setCopies] = useState<number>(1);
  const [showCompanyName, setShowCompanyName] = useState(true);
  const [showMrp, setShowMrp] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [isPrinting, setIsPrinting] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  const barcodeValue = item?.item_code || (item?.id ? `ITEM-${item.id}` : '1001');

  useEffect(() => {
    if (isOpen && svgRef.current && barcodeValue) {
      try {
        JsBarcode(svgRef.current, barcodeValue, {
          format: 'CODE128',
          lineColor: '#000000',
          width: 1.5,
          height: 35,
          displayValue: true,
          fontSize: 11,
          margin: 4,
          background: '#ffffff',
        });
      } catch (err) {
        console.error('[Barcode] JsBarcode generation error:', err);
      }
    }
  }, [isOpen, barcodeValue, layout]);

  if (!isOpen || !item) return null;

  const handlePrint = async () => {
    setIsPrinting(true);

    const svgHtml = svgRef.current ? svgRef.current.outerHTML : '';
    const companyTitle = showCompanyName ? activeCompany?.name || 'Retail Enterprise' : '';
    const mrpText = showMrp && item.item_mrp ? `MRP: ${getActiveCurrencySymbol()}${item.item_mrp.toFixed(2)}` : '';
    const priceText = showPrice ? `Special Price: ${getActiveCurrencySymbol()}${item.item_sale_unit_price.toFixed(2)}` : '';

    let singleLabelHtml = `
      <div class="barcode-label">
        ${companyTitle ? `<div class="company-name">${companyTitle}</div>` : ''}
        <div class="item-name">${item.item_name}</div>
        <div class="barcode-svg">${svgHtml}</div>
        <div class="price-row">
          ${mrpText ? `<span class="mrp">${mrpText}</span>` : ''}
          ${priceText ? `<span class="sale-price">${priceText}</span>` : ''}
        </div>
      </div>
    `;

    let html = '';
    const count = Math.max(1, copies);

    if (layout === 'thermal') {
      html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Barcode Label - ${item.item_name}</title>
  <style>
    @page {
      size: 50mm 30mm;
      margin: 0;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: Arial, sans-serif;
      background: #fff;
    }
    .barcode-label {
      width: 50mm;
      height: 30mm;
      box-sizing: border-box;
      padding: 2mm;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      page-break-after: always;
    }
    .company-name {
      font-size: 8pt;
      font-weight: bold;
      text-transform: uppercase;
      margin-bottom: 1mm;
      max-width: 46mm;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .item-name {
      font-size: 8pt;
      font-weight: 600;
      max-width: 46mm;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      margin-bottom: 1mm;
    }
    .barcode-svg svg {
      max-width: 44mm;
      height: auto;
    }
    .price-row {
      display: flex;
      justify-content: space-around;
      width: 100%;
      font-size: 8pt;
      font-weight: bold;
      margin-top: 1mm;
    }
    .mrp {
      text-decoration: line-through;
      color: #555;
    }
    .sale-price {
      color: #000;
    }
  </style>
</head>
<body>
  ${Array(count).fill(singleLabelHtml).join('\n')}
</body>
</html>`;
    } else {
      // A4 Grid (24-up: 3 cols x 8 rows or 40-up: 4 cols x 10 rows)
      const cols = layout === 'a4-24' ? 3 : 4;
      const colWidth = layout === 'a4-24' ? '65mm' : '48mm';
      const rowHeight = layout === 'a4-24' ? '35mm' : '28mm';

      html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>A4 Barcode Sheet - ${item.item_name}</title>
  <style>
    @page {
      size: A4;
      margin: 10mm 8mm;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: Arial, sans-serif;
      background: #fff;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(${cols}, ${colWidth});
      gap: 3mm;
    }
    .barcode-label {
      width: ${colWidth};
      height: ${rowHeight};
      border: 1px dashed #ccc;
      box-sizing: border-box;
      padding: 2mm;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
    }
    .company-name {
      font-size: 7pt;
      font-weight: bold;
      text-transform: uppercase;
      max-width: 100%;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .item-name {
      font-size: 7.5pt;
      font-weight: 600;
      max-width: 100%;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .barcode-svg svg {
      max-width: 40mm;
      height: 25px;
    }
    .price-row {
      display: flex;
      justify-content: space-around;
      width: 100%;
      font-size: 7.5pt;
      font-weight: bold;
      margin-top: 1mm;
    }
    .mrp {
      text-decoration: line-through;
      color: #666;
    }
  </style>
</head>
<body>
  <div class="grid">
    ${Array(count).fill(singleLabelHtml).join('\n')}
  </div>
</body>
</html>`;
    }

    try {
      await dispatchPrint({
        module: layout === 'thermal' ? 'pos' : 'reports',
        kind: 'html',
        title: `Barcode_${item.item_name || 'Label'}`,
        data: html,
        forceMode: layout === 'thermal' ? 'thermal' : 'normal',
      });
    } catch (err) {
      console.error('[Barcode] Print failed:', err);
    } finally {
      setIsPrinting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in-50"
    >
      <div
        className="w-full max-w-xl bg-card border border-border shadow-2xl rounded-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
              <Barcode className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">Print Barcode Labels</h2>
              <p className="text-xs text-muted-foreground">{item.item_name}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5">
          {/* Live Preview Card */}
          <div className="p-4 rounded-xl border border-border/80 bg-secondary/20 flex flex-col items-center justify-center">
            <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider mb-2">
              Live Label Preview (Code128)
            </span>
            <div className="bg-white text-black p-3 rounded-lg shadow-sm border border-neutral-300 w-56 flex flex-col items-center justify-center text-center">
              {showCompanyName && (
                <p className="text-[10px] font-bold uppercase truncate max-w-full text-neutral-800">
                  {activeCompany?.name || 'Retail Enterprise'}
                </p>
              )}
              <p className="text-[11px] font-semibold truncate max-w-full text-neutral-900 mt-0.5">
                {item.item_name}
              </p>
              <div className="my-1">
                <svg ref={svgRef} className="max-w-full" />
              </div>
              <div className="flex items-center justify-between w-full text-[10px] font-bold px-1 mt-0.5 text-neutral-900">
                {showMrp && item.item_mrp ? (
                  <span className="line-through text-neutral-500">MRP: {getActiveCurrencySymbol()}{item.item_mrp.toFixed(2)}</span>
                ) : (
                  <span />
                )}
                {showPrice && (
                  <span className="text-neutral-950 font-extrabold">
                    {getActiveCurrencySymbol()}{item.item_sale_unit_price.toFixed(2)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Configuration Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            {/* Sheet / Printer Layout */}
            <div className="space-y-1.5">
              <label className="font-semibold text-foreground">Label Format / Sheet</label>
              <ModernSelect
                value={layout}
                onChange={(e) => setLayout(e.target.value as any)}
                className="w-full h-9 px-3 bg-secondary/50 border border-border rounded-lg text-foreground focus:outline-none"
              >
                <option value="thermal">1-up Thermal Label (50mm x 30mm)</option>
                <option value="a4-24">A4 Sticker Sheet (24 Labels - 3x8)</option>
                <option value="a4-40">A4 Sticker Sheet (40 Labels - 4x10)</option>
              </ModernSelect>
            </div>

            {/* Copies */}
            <div className="space-y-1.5">
              <label className="font-semibold text-foreground">Number of Labels</label>
              <input
                type="number"
                min={1}
                max={500}
                value={copies}
                onChange={(e) => setCopies(Math.max(1, parseInt(e.target.value) || 1))}
                className="w-full h-9 px-3 bg-secondary/50 border border-border rounded-lg text-foreground font-mono focus:outline-none"
              />
            </div>
          </div>

          {/* Checkbox Options */}
          <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
            <label className="flex items-center gap-1.5 cursor-pointer text-foreground">
              <input
                type="checkbox"
                checked={showCompanyName}
                onChange={(e) => setShowCompanyName(e.target.checked)}
                className="rounded border-border"
              />
              Include Company Name
            </label>

            <label className="flex items-center gap-1.5 cursor-pointer text-foreground">
              <input
                type="checkbox"
                checked={showMrp}
                onChange={(e) => setShowMrp(e.target.checked)}
                className="rounded border-border"
              />
              Show MRP
            </label>

            <label className="flex items-center gap-1.5 cursor-pointer text-foreground">
              <input
                type="checkbox"
                checked={showPrice}
                onChange={(e) => setShowPrice(e.target.checked)}
                className="rounded border-border"
              />
              Show Sale Price
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-border bg-secondary/20 flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={onClose} className="text-xs h-8">
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handlePrint}
            disabled={isPrinting}
            className="text-xs h-8 font-semibold flex items-center gap-2"
          >
            <Printer className="w-3.5 h-3.5" />
            {isPrinting ? 'Dispatching to Printer...' : `Print ${copies} Label${copies > 1 ? 's' : ''}`}
          </Button>
        </div>
      </div>
    </div>
  );
};
