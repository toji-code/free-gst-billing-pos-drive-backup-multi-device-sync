# BGS Billing & GST MCP Server (`bgs-billing-mcp`)

A standalone, **strictly read-only** [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server that connects AI assistants (**Claude Desktop, Cursor, VS Code Copilot, Gemini CLI, MCP Inspector**) directly to your live BGS Billing & GST SQLite database over `stdio` JSON-RPC 2.0.

It reuses the application's **exact production TypeScript repositories** (zero duplicated accounting/GST logic, zero Electron imports) in read-only WAL mode (`readonly: true`, `PRAGMA query_only = ON`, `PRAGMA busy_timeout = 5000`), so you can query live books while the desktop app is open with **zero lock contention** and **zero risk of mutating accounting records**.

---

## Architecture

```text
  [ React UI ] ──IPC (376 local handlers)──▶ [ Electron Main + Read Worker ] ──┐
                                                                               ▼
                                                                 ( WAL Mode SQLite DB )
                                                                               ▲
  [ Claude / Cursor / VS Code / Gemini ] ──MCP (stdio)──▶ [ bgs-billing-mcp ] (Read-Only)
                                                          └─ Reuses exact TS Repos
```

### Production Guardrails
- **Zero `stdout` pollution:** `console.log`, `console.info`, and `console.debug` are redirected to `stderr` before any repository module loads.
- **True read-only WAL isolation:** Opens with `{ readonly: true, fileMustExist: true }`, `PRAGMA query_only = ON`, `PRAGMA busy_timeout = 5000`, `PRAGMA temp_store = MEMORY`. Never runs migrations or writes.
- **LLM context-window safety:** Every list/statement tool enforces pagination (`limit` default `25`, hard max `100`, `offset`, `totalCount`, `hasMore`) plus summary totals.
- **Clean Windows shutdown:** Closes the SQLite handle on `SIGINT`, `SIGTERM`, and `stdin` close so `.sqlite` / `-wal` / `-shm` locks release immediately.

---

## Build & Run

```bash
npm --prefix app run build:electron
npm --prefix app run mcp:start -- --db "/path/to/your/company.sqlite"
```

Database path resolution priority:
1. `--db <path>` CLI argument
2. `BGS_DB_PATH` environment variable
3. Active company in the standard BGS `userData/companies.json` registry

---

## Tools (12 — all `readOnlyHint: true`)

| Tool | Description | Example Query (EN / Hinglish) |
| :--- | :--- | :--- |
| `get_company_profile` | Company name, GSTIN, state, address, FY, Regular/Composition, currency | *"Meri company ka GSTIN aur active FY batao"* |
| `get_dashboard_summary` | Live KPIs (sales, purchases, expenses, receivables, payables, cash/bank, low stock) | *"Give me today's overall business snapshot"* |
| `search_business_data` | Ranked FTS5 search across parties, items, and invoices | *"Find invoice 14763 or items matching rice 5kg"* |
| `list_parties` | Filtered/paginated customers & suppliers with receivable/payable totals | *"Top 10 parties jinka payment pending hai"* |
| `get_party_statement` | Paginated party ledger with opening/closing balance | *"Show Rajesh Traders' last 10 ledger entries"* |
| `get_item_stock_and_ledger` | Inventory/low-stock snapshot or single-item stock breakdown & movement ledger | *"Which items are running low on stock?"* |
| `list_transactions` | Filtered/paginated sales, purchases, returns, payments, expenses | *"List unpaid sale invoices this month"* |
| `get_profit_and_loss` | Date-range Profit & Loss statement | *"What was our net profit from April to December?"* |
| `get_balance_sheet` | As-of-date Balance Sheet | *"Show the Balance Sheet as of 2026-12-31"* |
| `get_gst_return_summary` | `GSTR1`, `GSTR2`, `GSTR3B` (Rule 88A ITC + RCM cash-only), `GSTR4` | *"Is mahine ka GSTR-3B kitna payable hai?"* |
| `get_cash_and_bank_statement` | Cash-in-Hand summary + paginated bank account statement | *"Show my Cash-in-Hand balance and last 10 entries"* |
| `audit_business_anomalies` | Negative stock and negative party balance audit alerts | *"Check for any negative stock or balance issues"* |

## Resources (3)

| URI | Description |
| :--- | :--- |
| `bgs://company/profile` | Active company metadata JSON |
| `bgs://gst/current-month-3b` | Current month's GSTR-3B summary JSON |
| `bgs://gst/e-invoice-preview/{txnId}` | NIC-compliant E-Invoice IRN JSON preview for a specific transaction ID |

## Prompts (3)

| Prompt | Arguments | Purpose |
| :--- | :--- | :--- |
| `daily_closing_brief` | *(none)* | Owner's evening closing report (KPIs, cash/bank, anomalies, next-day actions) |
| `monthly_gst_filing_check` | `month`, `year` | Reconciles GSTR-1, GSTR-3B, Rule 88A ITC set-off, RCM cash-only tax, and anomalies |
| `party_collection_followup` | `partyName` | Pulls pending balance/invoices and drafts a polite WhatsApp/email reminder |

---

## Client Configuration

### Claude Desktop (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "bgs-billing": {
      "command": "node",
      "args": [
        "C:/path/to/app/dist-electron/electron/mcp/server.js",
        "--db",
        "C:/path/to/company.sqlite"
      ]
    }
  }
}
```

### Cursor (`.cursor/mcp.json`) / VS Code (`.vscode/mcp.json`)
```json
{
  "mcpServers": {
    "bgs-billing": {
      "command": "node",
      "args": [
        "${workspaceFolder}/app/dist-electron/electron/mcp/server.js"
      ],
      "env": {
        "BGS_DB_PATH": "C:/path/to/company.sqlite"
      }
    }
  }
}
```

> **Node ABI Note (`better-sqlite3`):** If `better-sqlite3` was rebuilt against Electron's Node ABI, run the server using Electron in pure Node mode (`ELECTRON_RUN_AS_NODE=1` with `command` pointing to `app/node_modules/.bin/electron` or the Electron binary), or rebuild `better-sqlite3` for your system Node version.
