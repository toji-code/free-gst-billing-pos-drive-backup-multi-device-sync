# Privacy Policy — BGS-BILLING-GST-SOFTWARE

**Last Updated:** December 2026  
**Effective Date:** December 2026  
**Application Name:** `BGS-BILLING-GST-SOFTWARE` (`com.bgs.billingsoftware`)  
**Official Portal:** [https://bgsbilling.pages.dev/](https://bgsbilling.pages.dev/)  
**Source Repository:** [https://github.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync](https://github.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync)  
**Developer Contact:** `toji.code.dev@gmail.com`

---

## 1. Overview & Commitment to Zero-Telemetry Local-First Privacy

**BGS-BILLING-GST-SOFTWARE** is a **100% free and open-source** offline-first desktop application for GST billing, retail POS, inventory management, double-entry accounting, multi-device sync, and encrypted cloud backups.

This Privacy Policy explains what information the application accesses, how user data is processed locally on your device, how optional **Google API Services** (`Google Drive` and `Gmail`) operate when you explicitly connect your Google Account, and how you control or revoke access at any time.

---

## 2. 100% Local-First Data Architecture

By design, BGS-BILLING-GST-SOFTWARE executes locally on your computer using embedded SQLite databases (`*.sqlite`):

- **Business Records Stay on Your Hardware:** All company profiles, GSTINs, customer & supplier ledgers, product catalogs, stock balances, invoices, purchase bills, POS receipts, bank/cash registers, accounting journals, and tax reports remain **100% on your local storage**.
- **Zero Developer Server Access:** The developer (`toji-code`) does **not** operate any centralized SaaS backend, telemetry collector, crash-analytics tracker, advertising SDK, or database relay storing your business accounting records.
- **No Sale or Commercial Monetization of Data:** We never collect, rent, sell, profile, or transfer your business or personal data to advertisers, data brokers, or third parties.

---

## 3. Google API Services User Data Policy & Limited Use Compliance

When you optionally click **"Sign in with Google"** inside BGS-BILLING-GST-SOFTWARE, authentication occurs directly between your desktop application and Google's OAuth 2.0 endpoints using the **Authorization Code Flow with PKCE (`S256`)** over a local loopback callback (`http://127.0.0.1`).

The application requests **only** the minimal permissions needed for the features you enable:

| Requested Google OAuth Scope | Purpose & Strict Scope Boundary | Data Handling |
| :--- | :--- | :--- |
| **`openid`**, **`userinfo.email`** (`email`), **`userinfo.profile`** (`profile`) | Displays your connected Google email address, display name, and avatar inside the **Sync, Backup & Accounts** panel so you can confirm which Google account is linked. | Stored locally on your machine; never transmitted to any developer server. |
| **`https://www.googleapis.com/auth/drive.file`** | Strictly limited to **files and folders created by BGS-BILLING-GST-SOFTWARE itself** inside a dedicated **`BGS_Billing_Backups`** folder in your personal Google Drive: (1) AES-256 encrypted `.bgsbak` disaster-recovery backups, (2) Multi-PC Drive Delta Sync sync-chunks you explicitly enable, and (3) public Online Storefront JSON catalogs published by you. | **Cannot read, list, modify, or delete** any unrelated files or folders in your Google Drive. |
| **`https://www.googleapis.com/auth/gmail.send`** | Strictly limited to **sending emails explicitly initiated by you**: (1) dispatching GST invoices, payment receipts, purchase orders, statements, or CA audit packages (with PDF/ZIP attachments) to your customer/accountant when you click **Send Email**, and (2) sending self-service 2FA / password-recovery One-Time Passwords (OTP) to your configured recovery email. | **Send-only scope.** BGS-BILLING-GST-SOFTWARE cannot read, search, index, download, monitor, or delete messages in your Gmail inbox. |

### Affirmative Limited Use Statement
BGS-BILLING-GST-SOFTWARE's use and transfer to any other app of information received from Google APIs will adhere strictly to the [**Google API Services User Data Policy**](https://developers.google.com/terms/api-services-user-data-policy), including the **Limited Use requirements**:

1. Google user data is used solely to provide user-facing backup, multi-device sync, online catalog publishing, and user-initiated email dispatch features inside the desktop application.
2. We do **not** transfer Google user data to third parties except as necessary to perform the user-requested operation (e.g., transmitting an invoice email to your chosen recipient via Google's `gmail.send` API) or as required by applicable law.
3. We do **not** use Google user data for serving advertisements, personalized targeting, creditworthiness assessments, or **training generalized AI / machine learning models**.
4. Human access to Google user data does not occur because tokens and backups stay strictly between your local computer and your own Google Account.

---

## 4. Credential Security, Encryption & Zero-Knowledge Lock Policy

- **OS-Backed Token Vault (`Electron safeStorage`):** Google OAuth 2.0 access and refresh tokens and Device App Lock PINs are stored exclusively on your computer encrypted using operating-system credential protection (`Electron safeStorage` backed by **Windows DPAPI**, **macOS Keychain**, or **Linux Secret Service**, with authenticated AES-256-GCM fallback).
- **Zero-Knowledge App Lock & Multi-User Staff PIN Policy:** Security locks (`Device App Lock` and `Multi-User Staff PIN`) are optional and **OFF by default**. When enabled, all PINs, salted `scrypt` hashes (`crypto.scryptSync`), salted SHA-256 Security Question answers, and RFC-6238 Authenticator App (TOTP) secrets remain strictly local on your hardware or inside your private company database. The developers of BGS-BILLING-GST-SOFTWARE maintain **no central authentication server, no escrow copy of your PINs or passwords, and no technical ability to bypass or reset** a local lock.
- **4-Layer User-Controlled Offline Recovery:** Before enabling Device App Lock or Multi-User Staff PIN, you enroll and control: (1) an offline Mobile Authenticator App (`TOTP`), (2) linked Google Account re-verification, (3) 3 Security Questions paired with a downloaded `.bgskey` recovery key file, and (4) local OS Administrator account rescue verification.
- **Encrypted Cloud Backups (`.bgsbak`):** Google Drive backup archives are encrypted client-side on your machine using **AES-256** before upload.

---

## 5. Optional Third-Party & User-Configured Integrations

1. **WhatsApp Business Pairing:** If enabled, uses local Chromium/WhatsApp Web multi-device session files saved strictly inside your local app user-data directory (`whatsapp-session/`) and communicates directly with WhatsApp servers only after you scan the pairing QR code.
2. **D2C Online Storefront & Direct Checkout Relay (Optional):** Static store catalogs published to GitHub Pages contain only the product names, prices, descriptions, and business contact details you choose to publish. If you configure a Direct Order Relay (such as a Cloudflare Worker + D1 endpoint), web customer orders are queued temporarily only until fetched into your desktop database.
3. **Custom SMTP / GitHub Update Checks:** If you click **Check Updates** in the title bar, the app performs a read-only HTTPS GET request to GitHub's public Releases API (`api.github.com/repos/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync/releases/latest`) containing no user or company data.

---

## 6. Data Retention, Deletion & Instant Access Revocation

You have complete, immediate control over your data and connected accounts:

- **Sign Out & Local Token Purge:** Open **Sync, Backup & Accounts** inside the app and click **Disconnect Google Account** to wipe locally encrypted OAuth tokens immediately.
- **Global Google OAuth Revocation:** Revoke access directly from Google at any time via [https://myaccount.google.com/permissions](https://myaccount.google.com/permissions).
- **Cloud Backup Deletion:** Delete the `BGS_Billing_Backups` folder directly from your Google Drive at any time.
- **Local Data Deletion:** Deleting your local company directory removes all SQLite company ledgers and backups permanently from your machine.

---

## 7. Children's Privacy

BGS-BILLING-GST-SOFTWARE is a business accounting and point-of-sale utility intended for commercial, accounting, and adult administrative use. It is not directed toward children under 13 (or the minimum digital consent age in your jurisdiction), and we do not knowingly collect personal information from minors.

---

## 8. Governing Law & Policy Changes

This Privacy Policy is governed by the laws of **India**, including applicable provisions of the Information Technology Act, 2000 and the Digital Personal Data Protection Act, 2023 (DPDPA) as applicable to client-side software. Updates to this policy will be published at [**https://bgsbilling.pages.dev/privacy**](https://bgsbilling.pages.dev/privacy) and inside this repository with an updated effective date.

---

## 9. Contact Information

For privacy inquiries, Google OAuth verification correspondence, or security vulnerability reports:

- **Developer Email:** `toji.code.dev@gmail.com`
- **Website:** [https://bgsbilling.pages.dev/privacy](https://bgsbilling.pages.dev/privacy)
- **GitHub Issue Tracker:** [https://github.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync/issues](https://github.com/toji-code/free-gst-billing-pos-drive-backup-multi-device-sync/issues)
