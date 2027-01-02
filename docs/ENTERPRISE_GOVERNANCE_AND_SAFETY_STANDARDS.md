# BGS Billing Software — Enterprise Governance & Safety Standards

Permanent engineering rulebook covering all 7 production reliability domains for developers and automated agents.

## 1. Statutory & Compliance Rules (India GST, Companies Act & DPDP Act 2023)
- **GST Rule 46 / 48 / 88A / 138:** `PrintDocumentSemantics` enforces legal From/To directionality; intra-state bills maintain strict `CGST === SGST` symmetry; NIC E-Way Bill JSON preserves `otherValue` conservation, blocks Cancelled (`txn_status = 4`) and Services-only (`HSN 99xxxx`) invoices, and computes Rule 138(10) validity.
- **Append-Only Audit Trail:** `kb_audit_log` records `CREATE`, `UPDATE`, `CANCEL`, `DELETE`, and E-Way Bill updates with UTC timestamps and before/after JSON snapshots. Neither `Verify & Heal` (`autoFixDataIssues()`) nor any UI endpoint may delete or truncate `kb_audit_log`.
- **DPDP Act 2023 Secret & PII Privacy:** Error logs, global crash handlers, JSON exports, and MCP/LLM tool outputs MUST pass through `redactSensitiveString()` / `redactSensitiveObject()` (`app/electron/services/governance-safety.ts`). API keys, Bearer tokens, OAuth/SMTP credentials, `pin_hash`, `password_hash`, and `totp_secret_enc` are never logged or exported.

## 2. Architecture & Multi-Company Isolation
- **Pure-Node Boundary:** Repositories, SQLite workers, migration engines, Tally/GST/EWB builders, and the MCP tool registry (`app/electron/mcp/tool-registry.ts`) MUST maintain **zero** static `electron` imports (enforced by `worker-no-electron-leak.test.js`).
- **SSOT Metrics:** Use centralized SQL expressions from `app/electron/db/accounting-metrics.ts`; never compute KPI totals by summing paginated client arrays.
- **IPC Contract:** Maintain **100% preload↔main IPC parity** (`0` dead invokes, `0` missing handlers). Validate IDs, numeric bounds, and paths inside every IPC handler.
- **Workspace Epoch Isolation:** Increment `__BGS_WORKSPACE_EPOCH__` and clear company-scoped Zustand caches and `McpChatbotDrawer` history on every company switch.

## 3. Security Rules (Zero-Trust Custody)
- **Machine-Local Encrypted BYOK Vault:** Store third-party API keys strictly in `userData/BillingApp/api-vault.enc.json` (`0o600`, atomic `.tmp.<pid>` rename) encrypted via OS `safeStorage` (or machine-bound AES-256-GCM fallback on headless Linux). Never return plaintext secrets to the renderer and never wipe ciphertext when the OS keyring is locked (`VAULT_LOCKED`).
- **Archive Safety:** `vyb-archive.ts` enforces Zip-Slip containment (`assertSafeEntryPath`), entry count cap (`<= 200`), and uncompressed size cap (`<= 1024 MB`).
- **Export Injection Defense:** Prefix string spreadsheet cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` (preserving signed numeric strings) via `sanitizeSpreadsheetCell()`. Strip illegal XML 1.0 control chars (`0x00–0x08`, `0x0B–0x0C`, `0x0E–0x1F`) via `stripIllegalXmlControlChars()`.
- **Network / SSRF & XSS:** Enforce `validateAndNormalizeBaseUrl()` (HTTPS for remote hosts; HTTP only for `localhost` / `127.0.0.1` / `::1`; blocks `file://`, `ftp://`, `javascript:`, and `169.254.169.254`). Zero `dangerouslySetInnerHTML` in chat/DB-text renderers.
- **Read-Only MCP Execution:** In-app chatbot executes only the 16 allowlisted read-only tools against short-lived `{ readonly: true }` SQLite handles closed immediately in `finally` (never mutating `PRAGMA query_only` on the shared write DB).

## 4. Export Data-Safety Rules
- **Zero Secret Leakage:** Full JSON Data Bundle passes through `redactSensitiveObject()`, and `.bgs` / `.sqlite` backups never include `api-vault.enc.json`.
- **Atomic Writes & Disk Space:** Write exports and backups via `writeFileAtomic()` (`.tmp.<pid>.<ts>` → `renameSync`) after checking `checkDiskSpaceForBytes(dir, 2.5 * size)`.
- **Self-Describing `.bgs` Header:** `BGSBAK02` embeds `formatVersion`, `companyUuid`, `companyName`, `gstin`, `schemaVersion`, `appVersion`, `createdAt`, and `sha256`.

## 5. Import & Restore Data-Safety Rules
- **Sandbox Pre-Validation:** Verify `BGSBAK02` SHA-256, `SQLite format 3` magic, `PRAGMA quick_check(1) === 'ok'`, and required core tables (`kb_firms`, `kb_transactions`, `kb_items`, `kb_names`) inside an isolated `os.tmpdir()` sandbox BEFORE closing or overwriting the live company DB.
- **Forward-Schema Guard:** Reject backups tagged with a migration number higher than `LATEST_SCHEMA_MIGRATION_NUM` (`041`).
- **Pre-Overwrite Auto-Rollback:** Copy live DB to `.pre-restore.bak` before atomic swap; automatically restore it if swap or reopen fails.

## 6. Scaling & Performance Rules
- **SQLite Pragmas:** `journal_mode = WAL`, `busy_timeout = 8000`, `synchronous = NORMAL`, `foreign_keys = ON`, `temp_store = MEMORY`, `cache_size = -16000` (16 MB page cache).
- **WAL Hygiene:** Call `checkpointWal()` (`PRAGMA wal_checkpoint(TRUNCATE)`) on clean close and after heavy imports so `.sqlite-wal` never bloats unboundedly.
- **Bounded Memory & Token Caps:** Paginate UI list queries; clamp chatbot loops (`maxToolSteps` `1..8`), tool payloads (`<= 12 KB` / `50` rows), and chat history (`<= 16` turns).

## 7. Operational Safety, Cross-Platform CI & Release Gates
- **Global Error Redaction:** `uncaughtException` and `unhandledRejection` redact secrets before writing to `startup.log`.
- **Clean Shutdown:** `before-quit` stops polling/timers, terminates Read Worker, checkpoints WAL, and closes DB handles cleanly.
- **Cross-Platform CI & 4-Gate Pipeline:** Zero hardcoded drive letters, zero ext4 case mismatches, temp files strictly in `os.tmpdir()` deleted in `finally`, and sequential `build:electron` → `test` → `typecheck` → `build` (`0` errors) before every push.
