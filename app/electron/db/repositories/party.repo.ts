import { getDatabaseConnection, SQLiteConnection } from '../connection';
import { scoreSearchMatch } from '../../services/search-tokenizer';
import { toTitleCase } from '../../../src/utils/text-format';
import { Party, PartyFilter, PartyGroup, PartyInput, PartySummaryStats } from '../../../src/types/party';
import { ActivityLoggerService } from '../../services/activity-logger.service';
import { recordSyncMutationLazy } from './sync-hook';
import { syncOpeningBalanceJournals } from './ledger-posting';

export class PartyRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  public listParties(filter?: PartyFilter): Party[] {
    const conn = this.getConn();
    let query = "SELECT * FROM kb_names WHERE name_is_active = 1 AND COALESCE(name_type, 1) != 4 AND LOWER(TRIM(full_name)) != 'cash sale'";
    const params: any[] = [];

    if (filter?.type && filter.type > 0) {
      if (filter.type === 1) {
        // Customers (Customer or Both)
        query += ' AND name_type IN (1, 3)';
      } else if (filter.type === 2) {
        // Suppliers (Supplier or Both)
        query += ' AND name_type IN (2, 3)';
      }
    }

    if (filter?.group_id && filter.group_id > 0) {
      query += ' AND party_group_id = ?';
      params.push(filter.group_id);
    }

    const searchQ = filter?.search ? filter.search.trim() : '';

    query += ' ORDER BY full_name ASC';
    let rows = conn.prepare(query).all(...params) as Party[];

    if (searchQ.length > 0) {
      const scored: Array<{ row: Party; score: number }> = [];
      for (const r of rows) {
        const s = scoreSearchMatch(
          {
            name: String(r.full_name || ''),
            phone: String(r.phone_number || ''),
            gstin: String(r.name_gstin_number || ''),
            address: [r.address, r.name_shipping_address, r.name_state, r.pincode].filter(Boolean).join(' '),
          },
          searchQ
        );
        if (s > 0) scored.push({ row: r, score: s });
      }
      scored.sort((a, b) => b.score - a.score || String(a.row.full_name || '').localeCompare(String(b.row.full_name || '')));
      rows = scored.map((x) => x.row);
    }

    return rows;
  }

  public getPartyById(id: number): Party | null {
    const conn = this.getConn();
    const row = conn.prepare('SELECT * FROM kb_names WHERE name_id = ?').get(id);
    return (row as Party) || null;
  }

  public createParty(data: PartyInput): Party {
    const conn = this.getConn();
    // Compute starting balance if opening balance is provided
    let calculatedAmount = data.amount ?? 0.0;
    if (data.opening_balance && data.opening_balance > 0) {
      if (data.opening_balance_type === 'to_pay') {
        calculatedAmount = -Math.abs(data.opening_balance);
      } else {
        calculatedAmount = Math.abs(data.opening_balance);
      }
    }

    const res = conn.prepare(`
      INSERT INTO kb_names (
        full_name, phone_number, email, amount, opening_balance, opening_balance_type,
        address, pincode, name_gstin_number, gst_type, name_state,
        name_shipping_address, name_shipping_pincode, name_type,
        credit_limit, credit_limit_enabled, party_group_id, name_is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(
      toTitleCase(data.full_name) || data.full_name,
      data.phone_number || '',
      data.email || '',
      calculatedAmount,
      data.opening_balance || 0.0,
      data.opening_balance_type || 'to_receive',
      data.address || '',
      data.pincode || '',
      data.name_gstin_number || '',
      data.gst_type || 'Unregistered',
      data.name_state || '29-Karnataka',
      data.name_shipping_address || '',
      data.name_shipping_pincode || '',
      data.name_type ?? 1,
      data.credit_limit || 0,
      data.credit_limit_enabled ?? 0,
      data.party_group_id ?? 1
    );

    const insertedId = res.lastInsertRowid;
    syncOpeningBalanceJournals(conn);
    recordSyncMutationLazy({ tableName: 'kb_names', pkValue: insertedId, operation: 'UPSERT' }, conn);
    const created = this.getPartyById(insertedId)!;
    ActivityLoggerService.log(
      {
        actionType: 'CREATE',
        moduleName: 'Parties',
        description: `Created party "${created.full_name}" (${created.name_type === 2 ? 'Supplier' : created.name_type === 3 ? 'Customer & Supplier' : 'Customer'})`,
        entityType: 'party',
        entityId: created.name_id,
      },
      conn
    );
    return created;
  }

  public updateParty(id: number, data: PartyInput): Party {
    const conn = this.getConn();
    conn.prepare(`
      UPDATE kb_names SET
        full_name = ?,
        phone_number = ?,
        email = ?,
        address = ?,
        pincode = ?,
        name_gstin_number = ?,
        gst_type = ?,
        name_state = ?,
        name_shipping_address = ?,
        name_shipping_pincode = ?,
        name_type = ?,
        credit_limit = ?,
        credit_limit_enabled = ?,
        party_group_id = ?,
        name_date_modified = CURRENT_TIMESTAMP
      WHERE name_id = ?
    `).run(
      toTitleCase(data.full_name) || data.full_name,
      data.phone_number || '',
      data.email || '',
      data.address || '',
      data.pincode || '',
      data.name_gstin_number || '',
      data.gst_type || 'Unregistered',
      data.name_state || '29-Karnataka',
      data.name_shipping_address || '',
      data.name_shipping_pincode || '',
      data.name_type ?? 1,
      data.credit_limit || 0,
      data.credit_limit_enabled ?? 0,
      data.party_group_id ?? 1,
      id
    );

    recordSyncMutationLazy({ tableName: 'kb_names', pkValue: id, operation: 'UPSERT' }, conn);
    const updated = this.getPartyById(id)!;
    ActivityLoggerService.log(
      {
        actionType: 'UPDATE',
        moduleName: 'Parties',
        description: `Updated party details for "${updated.full_name}"`,
        entityType: 'party',
        entityId: id,
      },
      conn
    );
    return updated;
  }

  public archiveParty(id: number): boolean {
    const conn = this.getConn();
    const party = this.getPartyById(id);
    const res = conn.prepare('UPDATE kb_names SET name_is_active = 0, name_date_modified = CURRENT_TIMESTAMP WHERE name_id = ?').run(id);
    if (res.changes > 0) {
      recordSyncMutationLazy({ tableName: 'kb_names', pkValue: id, operation: 'DELETE' }, conn);
      ActivityLoggerService.log(
        {
          actionType: 'DELETE',
          moduleName: 'Parties',
          description: `Deleted / Archived party "${party?.full_name || `#${id}`}"`,
          entityType: 'party',
          entityId: id,
        },
        conn
      );
    }
    return res.changes > 0;
  }

  public getPartySummaryStats(): PartySummaryStats {
    const conn = this.getConn();
    const rows = conn.prepare("SELECT amount, name_type FROM kb_names WHERE name_is_active = 1 AND COALESCE(name_type, 1) != 4 AND LOWER(TRIM(full_name)) != 'cash sale'").all() as { amount: number; name_type: number }[];

    let totalToReceive = 0;
    let totalToPay = 0;
    let customerCount = 0;
    let supplierCount = 0;

    for (const r of rows) {
      if (r.amount > 0) {
        totalToReceive += r.amount;
      } else if (r.amount < 0) {
        totalToPay += Math.abs(r.amount);
      }

      if (r.name_type === 1 || r.name_type === 3) customerCount++;
      if (r.name_type === 2 || r.name_type === 3) supplierCount++;
    }

    return {
      totalToReceive,
      totalToPay,
      totalParties: rows.length,
      customerCount,
      supplierCount,
    };
  }

  public listPartyGroups(): PartyGroup[] {
    const conn = this.getConn();
    return conn.prepare('SELECT * FROM kb_party_groups ORDER BY group_id ASC').all() as PartyGroup[];
  }

  public createPartyGroup(name: string, description?: string): PartyGroup {
    const conn = this.getConn();
    const res = conn.prepare('INSERT INTO kb_party_groups (group_name, group_description) VALUES (?, ?)').run(name, description || '');
    return conn.prepare('SELECT * FROM kb_party_groups WHERE group_id = ?').get(res.lastInsertRowid) as PartyGroup;
  }
}
