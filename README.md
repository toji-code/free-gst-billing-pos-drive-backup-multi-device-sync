<div align="center">

# BGS-BILLING-GST-SOFTWARE

### 100% Free & Open-Source GST Billing, Retail POS, Double-Entry Accounting, Google Drive Encrypted Backup & Multi-Device Sync Software

[![100% Free Forever](https://img.shields.io/badge/Price-100%25_Free_Forever-10B981?style=for-the-badge)](#100-free-forever--zero-subscriptions)
[![MIT License](https://img.shields.io/badge/License-MIT-D97706?style=for-the-badge)](LICENSE)
[![Electron 45](https://img.shields.io/badge/Electron-45-47848F?style=for-the-badge&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![SQLite WAL](https://img.shields.io/badge/SQLite-WAL_Offline_First-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://sqlite.org/)
[![Cross-Platform](https://img.shields.io/badge/OS-Windows_%7C_macOS_%7C_Linux-B91C1C?style=for-the-badge)](#-download--1-line-quick-install)

Built for Indian MSMEs, retail counters, wholesalers, distributors, and manufacturers who demand desktop speed, complete local data ownership, statutory GST accuracy, and **zero subscriptions or locked paywalls—forever**.

### 🌐 [**Download Latest Installer (Windows / macOS / Linux) →**](https://toji-code.github.io/free-gst-billing-pos-drive-backup-multi-device-sync/download/)
[Official Portal (`toji-code.github.io`)](https://toji-code.github.io/) • [GitHub Releases](https://github.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync/releases/latest) • [Privacy Policy](https://toji-code.github.io/privacy.html) • [Terms of Service](https://toji-code.github.io/terms.html)

</div>

---

## 💎 100% Free Forever — Zero Subscriptions

**BGS-BILLING-GST-SOFTWARE** is distributed as **100% free and open-source software under the MIT License**:

- **Zero Monthly or Yearly Renewals:** Install on unlimited shop counters and computers with zero per-seat licensing fees.
- **No Feature Paywalls:** Every module—GST filing reports, POS, multi-godown inventory, BOM manufacturing, double-entry accounting, LAN multi-PC sync, encrypted Google Drive backup, WhatsApp automation, and the online storefront—is unlocked out of the box.
- **Zero Per-Invoice Cloud Limits:** All billing, ledgers, and stock math run locally on SQLite WAL at native desktop speed—even when the internet is offline.
- **Built-In Auto-Updater:** Check and install new GitHub releases directly from the floating top title bar (**Check Updates**).

---

## ⚡ Download & 1-Line Quick Install

Grab native installers from [**Download Portal**](https://toji-code.github.io/free-gst-billing-pos-drive-backup-multi-device-sync/download/) or [**GitHub Releases**](https://github.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync/releases/latest), or install in one terminal command:

### Windows 10 / 11 (PowerShell)
```powershell
irm https://raw.githubusercontent.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync/main/scripts/install.ps1 | iex
```
Downloads **`BGS-BILLING-GST-SOFTWARE-Setup-*.exe`** (NSIS Setup Wizard with Start Menu & Desktop shortcuts) and launches installation automatically.

### macOS & Linux (Terminal)
```bash
curl -fsSL https://raw.githubusercontent.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync/main/scripts/install.sh | bash
```

| Platform | Package Format | Architecture | Direct Link |
| :--- | :--- | :--- | :--- |
| **Windows 10 / 11** | NSIS Setup Wizard (`.exe`) | `x64` | [Latest Windows Setup `.exe`](https://github.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync/releases/latest) |
| **macOS** | Disk Image (`.dmg` / `.zip`) | Universal (`arm64` + `x64`) | [Latest macOS `.dmg`](https://github.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync/releases/latest) |
| **Linux** | `.AppImage` / `.deb` | `x64` | [Latest Linux Package](https://github.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync/releases/latest) |

---

## 🚀 Complete Free Feature Suite

### 1. Complete Indian GST Billing & E-Invoicing
- **Full Sales Lifecycle:** Tax Invoices, Retail POS Bills, Estimates / Quotations, Proforma Invoices, Sale Orders (including auto-synced Online Store orders), Delivery Challans, and Sale Returns / Credit Notes.
- **GST Filing & Returns:** Built-in **GSTR-1** (`B2B`, `B2CL`, `B2CS`, `CDNR` + JSON export), **GSTR-2 / GSTR-2B ITC Reconciliation**, **GSTR-3B Monthly Summary**, **GSTR-9 Annual Return**, and **HSN/SAC Tax Summary**.
- **E-Way Bill & NIC E-Invoice:** One-click E-Way Bill and E-Invoice JSON generation with GSTIN state-code detection and reverse-charge toggles.
- **Thermal & A4 Print Studio:** Customizable `58mm` / `80mm` thermal rolls and A4 GST invoice templates with digital signatures, bank details, live dynamic UPI QR codes, and PDF export.

### 2. Lightning-Fast Retail & Barcode POS
- Keyboard-first counter billing (`F1`–`F12`) with USB barcode scanner and weighing-scale integration.
- Multi-cart tabs, Hold & Resume Bills, Split / Cash / UPI / Card / Credit tenders, live dynamic UPI payment QR, quick customer creation, and loyalty points.
- Full-screen counter workspace with quick **`Esc × 2`** bill exit, auto-hiding top updater/window bar, and bottom-edge Windows Taskbar reveal.

### 3. Offline-First Local SQLite Engine + Encrypted Google Drive Cloud Backup
- Powered by embedded **SQLite WAL** (`sql.js` + automatic checkpoint durability) so searches, invoices, and reports execute instantaneously without cloud latency.
- **Zero-Config Google OAuth 2.0 (PKCE):** Built-in Desktop OAuth integration lets you connect Google Drive in 1 click using strictly scoped `drive.file` permissions (`BGS_Billing_Backups` folder only).
- **Automated AES-256 Encrypted `.bgsbak` Backups:** Custom scheduling (`Hourly`, `Every 6h`, `Daily`, `Weekly`, `Monthly`, `On Close`) to both local folders and your Google Drive with configurable retention cleanup.

### 4. LAN Multi-Device / Multi-PC Real-Time Sync
- Connect billing counters, godowns, and back-office laptops over **Local Area Network (LAN Sync)**, **Google Drive Delta Sync**, or **Hybrid Sync**—with zero paid cloud database servers.
- Live pairing PIN verification, automatic host discovery, company-UUID isolated sync workspaces, atomic snapshot transfer, and live sync status telemetry in the header.

### Security & Zero-Knowledge Local Encryption Policy
- **Zero-Friction Startup by Default:** Both **App Lock (Device-Only PIN)** and **Multi-User Staff PIN** are **OFF by default** so offline businesses launch straight into billing without mandatory sign-in walls.
- **Zero-Knowledge Local Protection:** All PINs, passwords, Security Questions (salted SHA-256), and RFC 6238 TOTP secrets remain strictly encrypted on your hardware via OS DPAPI / Keychain / Secret Service—BGS Billing operates **no central password server** and cannot remotely unlock or reset forgotten PINs.
- **4-Layer Offline-Capable Recovery:** Enabling any lock requires enrolling (1) Mobile Authenticator App (TOTP), (2) Google Account OAuth re-verification, (3) 3 Security Questions + `.bgskey` Recovery File download, and (4) Emergency OS Administrator verification.

### 5. Built-In WhatsApp Business Automation & Direct 1-Click PDF Email Dispatch
- **WhatsApp Business Multi-Device:** Local QR pairing (`whatsapp-web.js`), automatic startup reconnect, **Primary + Failover Multi-Account** support, top-header connection popover, human-paced queuing, and automated PDF invoice attachment delivery.
- **Direct 1-Click Gmail & SMTP Dispatch:** Email GST invoice PDFs, CA audit packages, or account recovery OTPs directly from your connected Gmail (`gmail.send`) or custom SMTP server.

### 6. Zero-Cost Online Storefront & WhatsApp Order Capture
- Generate a responsive static **D2C Online Storefront** (`storefront-web/`) hosted free on GitHub Pages with theme presets, category filtering, Indian 6-digit Pincode & GPS checkout address lookup, and customer order history.
- Supports both **Direct Checkout Orders** (via optional Cloudflare Workers + D1 relay) and **Order via WhatsApp**, automatically syncing web orders directly into **Sale → Sale Orders** (`Online Store` badge) for 1-click conversion into GST invoices.

### 7. Multi-Godown Inventory, Batches, Serials & Manufacturing (BOM)
- Unlimited Warehouses / Godowns with inter-warehouse Stock Transfers, Stock Adjustments, Bulk Spreadsheet Editor, and party-wise custom pricing rules.
- Full **Batch/Lot & Expiry** tracking, **Serial/IMEI** unit traceability, multi-component **Bill of Materials (BOM)** production runs, and a **Barcode Label Studio** (`A4` & thermal sheets).

### 8. 56+ Financial & Double-Entry Accounting Reports
- **Automated Double-Entry GL:** Every voucher automatically posts balanced Debit/Credit entries into `journal_entries` across Schedule III Chart of Accounts, Day Book, Trial Balance, Profit & Loss, and Balance Sheet.
- **Complete MIS Library (`56` Reports Across `9` Categories):** Sale/Purchase Registers, Party Ageing, Bill-Wise Profit, Stock & Batch Expiry, Cash/Bank/Cheque/Loan Registers, BRS, **TDS/TCS (27EQ)**, Fixed Asset SLM/WDV Depreciation, Year-End Closing Wizard, Read-Only `.vyp` & Tally XML Migration, Excel/CSV export, and MCA CA Audit Trail.

---

## 🏗️ Repository Architecture

```text
├── app/                         # Electron 45 + React 19 + TypeScript Desktop App
│   ├── electron/
│   │   ├── main/                # Frameless window lifecycle & multi-company manager
│   │   ├── db/
│   │   │   ├── migrations/      # Idempotent SQLite WAL schema migrations
│   │   │   ├── migration-vyp/   # Read-only .vyp archive reader & reconciler
│   │   │   └── repositories/    # 25+ typed SQLite domain repositories
│   │   ├── ipc/                 # Typed IPC handlers + GitHub auto-updater
│   │   ├── preload/             # Context-isolated contextBridge API
│   │   └── services/            # Google OAuth2 PKCE, Drive Backup, WhatsApp, Sync, Print, Mailer
│   └── src/
│       ├── features/            # 20+ modular UI suites (POS, Accounting, Reports, Marketing, etc.)
│       ├── store/               # Zustand reactive stores
│       ├── components/          # Shared UI, floating CustomTitleBar, modals & print templates
│       └── utils/               # RBAC, currency FX, keyboard shortcuts & exporters
├── storefront-web/              # Free static D2C Online Storefront (GitHub Pages)
├── download-site/               # Official Product Showcase & Download Landing Page (/download/)
├── cloudflare-relay/            # Optional free-tier Cloudflare Worker + D1 Direct Order Relay
├── scripts/                     # 1-Line Windows PowerShell & macOS/Linux Bash installers
├── .github/workflows/           # Automated Multi-OS Release Builds & GitHub Pages Deploy
├── PrivacyPolicy.md             # Full Google OAuth 2.0 Privacy Policy
├── TermsOfService.md            # Open-Source & Usage Terms of Service
├── SETUP_GOOGLE_CLOUD.md        # Optional self-hosting guide for custom Google OAuth Client IDs
└── LICENSE                      # MIT License (100% Free Personal & Commercial Use)
```

---

## 🛠️ Build From Source

### Prerequisites
- **Node.js 20+** and **npm 10+**
- **Git**

### Commands
```bash
# 1. Clone the repository
git clone https://github.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync.git
cd free-gst-billing-pos-drive-backup-multi-device-sync

# 2. Prepare clean seed stub (first-time local source build)
cp app/electron/db/seed/default_data.example.ts app/electron/db/seed/default_data.ts

# 3. Install dependencies
npm --prefix app install

# 4. Launch Vite + Electron dev environment
npm --prefix app run dev

# 5. Typecheck & Production Build
npm --prefix app run typecheck
npm --prefix app run build

# 6. Build native installers (output to app/release/)
npm --prefix app run package:win     # Windows NSIS Setup (.exe)
npm --prefix app run package:mac     # macOS Universal (.dmg & .zip)
npm --prefix app run package:linux   # Linux (.AppImage & .deb)
```

---

## 📄 License, Privacy & Official Links

- **License:** [MIT License](LICENSE) — 100% free for personal and commercial use.
- **Official Developer Portal:** [https://toji-code.github.io/](https://toji-code.github.io/)
- **Download Page:** [https://toji-code.github.io/free-gst-billing-pos-drive-backup-multi-device-sync/download/](https://toji-code.github.io/free-gst-billing-pos-drive-backup-multi-device-sync/download/)
- **Privacy Policy:** [https://toji-code.github.io/privacy.html](https://toji-code.github.io/privacy.html) ([`PrivacyPolicy.md`](PrivacyPolicy.md))
- **Terms of Service:** [https://toji-code.github.io/terms.html](https://toji-code.github.io/terms.html) ([`TermsOfService.md`](TermsOfService.md))
- **Support & Issues:** [GitHub Issues](https://github.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync/issues) • `toji.code.dev@gmail.com`
