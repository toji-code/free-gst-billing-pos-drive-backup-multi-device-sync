# Print Architecture — BGS Billing & GST Software

BGS Billing uses **one canonical, zero-preview direct print pipeline** (`PrintDispatcher`): crisp `#000000` thermal receipts, native ESC/POS (`GS V 66 0` auto-cut + `GS ( k` UPI QR), zero garbage-code spooling, and a minimal circling spinner while spooling.

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Layer 1: Settings & Device Registry (SQLite kb_settings/print_config_v2)│
│  • Thermal Printer: deviceName, rollWidth ('58mm' | '80mm'),            │
│    engine ('escpos' | 'driver'), darkness, autoCut, openDrawer, copies  │
│  • Regular Printer: deviceName, paperSize ('A4' | 'A5'),                │
│    orientation ('portrait' | 'landscape'), copies                       │
│  • moduleRouting: sale/pos → thermal; purchase/reports/accounting/      │
│                   analytics → normal                                    │
│  • autoPrintOnSave: boolean (default: false)                            │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Layer 2: Canonical PrintDispatcher (app/src/services/print-dispatcher.ts)
│  • Single entry point: dispatchPrint({ module, kind, data })            │
│  • Zero preview modals, zero React DOM scraping, zero 180ms delays      │
│  • Minimal circling spinner (print.store.isPrinting) — errors only      │
│  • 1000ms double-click cooldown guard                                   │
│  • Pure PDF export: dispatchExportPdf({ kind, data, filename })         │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Layer 3: Electron OS Spooler (app/electron/services/print.service.ts)   │
│  • print:getPrinters → canonical printer discovery (getPrintersAsync)   │
│  • print:escpos → verified ESC/POS bytes via Windows winspool.drv       │
│  • print:directHtml → hidden offscreen BrowserWindow (silent: true)     │
│    + offline/paper-out check + 10s timeout + dynamic roll height        │
│  • print:exportPdf → Chromium printToPDF() (never sent raw to spooler)  │
└─────────────────────────────────────────────────────────────────────────┘
```

## Non-Negotiable Print Standards
1. **Single Entry Point:** Every Print button, `Ctrl+P`, and `Auto-Print on Save` calls `dispatchPrint({ module, kind, data })`.
2. **Zero Preview Modals & Zero DOM Scraping:** All HTML/ESC-POS output is generated deterministically from structured data.
3. **Minimal Spinner, Quiet Success:** Show a small circling spinner while spooling (`isPrinting`). Never show noisy `"Sent Invoice to Printer"` banners — surface errors only when printing fails (offline, paper out, unconfigured printer).
4. **Zero Dead Toggles:** Every control in `Settings → Print` maps directly to a live backend or builder behavior.
5. **Blank-by-Default Notes:** Hardcoded sample notes are prohibited; footer/terms blocks render only when non-empty.
6. **No Blobs in `localStorage`:** Strip `logoDataUrl` and `signatureDataUrl` before writing `print_config_v2` to `localStorage`.
7. **Never send raw `%PDF` or PostScript bytes** to a Windows printer spooler.
