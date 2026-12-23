# Print Architecture — BGS Billing & GST Software

BGS Billing uses a **3-layer deterministic print pipeline** designed to match Vyapar/POS reliability: crisp `#000000` thermal receipts, hardware auto-cut (`GS V 66 0`), zero garbage-code spooling, and instant direct printing.

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Layer 1: Device Registry (SQLite kb_settings / print_config_v2)         │
│  • Regular Printer: deviceName, paperSize ('A4' | 'A5'), copies         │
│  • Thermal Printer: deviceName, rollWidth ('58mm' | '80mm'),            │
│    engine ('driver' | 'escpos'), autoCut, openDrawer, darkness, copies  │
│  • directPrintByDefault: boolean (default: true)                        │
│  • moduleRouting: sale/pos → thermal; purchase/reports/accounting/      │
│                   analytics → normal                                    │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Layer 2: Pure Deterministic Builders (Zero React DOM Scraping)          │
│  • buildThermalEscPosBuffer(doc, opts) → Buffer (ESC @ ... GS V 66 0)   │
│  • buildThermalHtml(doc, opts) → pure #000000 high-contrast HTML        │
│  • buildPrintableHtmlDocument(...) → isolated A4/A5/thermal HTML        │
│  • Footer/Terms omitted automatically when blank                        │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Layer 3: Electron OS Spooler (app/electron/services/print.service.ts)   │
│  • print:getPrinters / print:listPrinters → getPrintersAsync()          │
│  • print:directHtml → hidden offscreen BrowserWindow (silent: true)     │
│    + strict deviceName validation + optional post-print GS V 66 0 cut   │
│  • print:escpos → verified ESC/POS bytes via Windows winspool.drv       │
│  • print:exportPdf → Chromium printToPDF() (never sent raw to spooler)  │
└─────────────────────────────────────────────────────────────────────────┘
```

## Safety Rules
1. **Never send raw `%PDF` or PostScript bytes** to a Windows printer spooler.
2. **Only send verified ESC/POS command buffers** (`ESC @` … `GS V 66 0`) to a user-configured **Thermal** printer.
3. **Always validate `deviceName`** against `webContents.getPrintersAsync()` before spooling; fail gracefully if missing/offline.
4. **Never write multi-MB base64 logo/signature blobs** into `localStorage` or `print_config_v2`.
5. **Pure `#000000` thermal CSS** (`-webkit-font-smoothing: none`, bold weights `600–800`, zero gray dithering).
6. **Blank footer notes by default** — render footer/terms only when the user explicitly supplies custom text.
