# Multi-Device Sync Architecture — BGS Billing & GST Software

Canonical rules governing **LAN Sync**, **Google Drive Delta Sync**, **Hybrid Mode**, **Revoke Access**, and **Conflict Resolution**.

## 1. Revoke Access Rule (Zero Mystery Passwords)
- Clicking **Revoke & Wipe** on the Host PC marks `deviceId` as `REVOKED` and returns `403 REVOKED_AND_WIPED` on subsequent requests.
- On the revoked Client PC:
  - Disconnect LAN/Drive sync immediately.
  - Close the revoked company's SQLite handle, remove only that company's local copy & pairing credentials, and leave any other local companies untouched.
  - **NEVER call `SecurityService.lockSession()`** or invent a password/PIN lock on the Client device.
  - Return cleanly to the Company Switcher / Welcome Screen with a clear notice: `"Access to <Company Name> was revoked by the Host PC."`
- Explicitly re-pairing later with a valid Host PIN unmarks the revocation block in `SecureVaultService`.

## 2. Offline-First 2-Way Delta Rule (LAN / Drive / Hybrid)
- Day-to-day syncing **always** uses the append-only `sync_outbox`:
  - **LAN:** `POST /api/sync/exchange` performs a 2-way delta exchange (Client pushes queued outbox events, then pulls Host deltas since `lastSyncedSeq`).
  - **Google Drive:** Uploads/merges `delta_*.json` packets.
- Full-company snapshots are used **only** for initial pairing (bootstrap) or explicit user-confirmed Disaster Recovery / Replace Current Company.

## 3. Hybrid Batch Mutex Rule
- In `HYBRID` mode, `LanSyncService` and `DriveDeltaSyncService` must acquire the shared in-process `withSyncBatchLock(...)` mutex from `sync-engine.service.ts` before applying remote sync batches so they never race on the same SQLite database.

## 4. Timeline & Conflict Audit Rule
- Last-Write-Wins (LWW) prefers monotonic logical sequence (`sync_seq` / `sync_version`) when present on both sides, falling back to `updated_at_utc`.
- Every losing edit skipped by LWW is recorded in the append-only `sync_conflicts` audit table (`table_name`, `record_uuid`, `local_payload`, `remote_payload`, `winning_side`, `reason`, `resolved_at`).

## 5. Promote-to-Host & Pre-Overwrite Safeguard
- Before any `replace_current` snapshot pull, the UI displays local unsynced `sync_outbox` counts and warns users to click **Sync Now** first.
- A Secondary/Client PC with the newer working database can explicitly **Promote This PC as Host** to switch `lanRole` to `'HOST'` and start serving the LAN.
