import { getDatabaseConnection } from '../connection';
import { SQL_TXN_TOTAL } from '../accounting-metrics';
import { SearchResultItem } from '../../../src/types/search';

export class SearchRepository {
  public search(rawQuery: string): SearchResultItem[] {
    const q = rawQuery.trim();
    if (!q) return this.getDefaultActions();

    const conn = getDatabaseConnection();
    const pattern = `%${q}%`;
    const results: SearchResultItem[] = [];

    // 1. Matches Quick Actions
    const defaultActions = this.getDefaultActions();
    const matchedActions = defaultActions.filter(
      (a) =>
        a.title.toLowerCase().includes(q.toLowerCase()) ||
        a.subtitle.toLowerCase().includes(q.toLowerCase())
    );
    results.push(...matchedActions);

    // 2. Search Parties (kb_names)
    try {
      const parties = conn
        .prepare(`
          SELECT name_id, full_name, phone_number, name_gstin_number, amount, name_type 
          FROM kb_names 
          WHERE name_is_active = 1 
            AND COALESCE(name_type, 1) != 4
            AND (full_name LIKE ? OR phone_number LIKE ? OR name_gstin_number LIKE ?)
          LIMIT 6
        `)
        .all(pattern, pattern, pattern) as any[];

      for (const p of parties) {
        const bal = Number(p.amount) || 0;
        const typeStr = p.name_type === 2 ? 'Supplier' : 'Customer';
        const balStr =
          bal >= 0 ? `₹${bal.toFixed(2)} Rec` : `₹${Math.abs(bal).toFixed(2)} Pay`;

        results.push({
          id: `party_${p.name_id}`,
          category: 'party',
          title: p.full_name,
          subtitle: `${typeStr} • Phone: ${p.phone_number || 'N/A'}${p.name_gstin_number ? ` • GSTIN: ${p.name_gstin_number}` : ''}`,
          badge: balStr,
          route: 'parties',
          payload: { partyId: p.name_id },
        });
      }
    } catch (err) {
      console.error('[SearchRepo] Error querying parties:', err);
    }

    // 3. Search Items (kb_items)
    try {
      const items = conn
        .prepare(`
          SELECT item_id, item_name, item_code, item_hsn_sac_code, item_sale_unit_price, item_stock_quantity 
          FROM kb_items 
          WHERE item_is_active = 1 
            AND (item_name LIKE ? OR item_code LIKE ? OR item_hsn_sac_code LIKE ?)
          LIMIT 6
        `)
        .all(pattern, pattern, pattern) as any[];

      for (const it of items) {
        const price = Number(it.item_sale_unit_price) || 0;
        const stock = Number(it.item_stock_quantity) || 0;

        results.push({
          id: `item_${it.item_id}`,
          category: 'item',
          title: it.item_name,
          subtitle: `SKU: ${it.item_code || 'N/A'}${it.item_hsn_sac_code ? ` • HSN: ${it.item_hsn_sac_code}` : ''}`,
          badge: `Stock: ${stock} • ₹${price.toFixed(2)}`,
          route: 'items',
          payload: { itemId: it.item_id },
        });
      }
    } catch (err) {
      console.error('[SearchRepo] Error querying items:', err);
    }

    // 4. Search Vouchers (kb_transactions)
    try {
      const txns = conn
        .prepare(`
          SELECT t.txn_id, t.txn_ref_number_char, t.txn_type, t.txn_sub_type, t.txn_date, 
                 ${SQL_TXN_TOTAL('t')} as txn_total_amount, p.full_name as party_name
          FROM kb_transactions t
          LEFT JOIN kb_names p ON t.txn_name_id = p.name_id
          WHERE t.txn_ref_number_char LIKE ? 
             OR p.full_name LIKE ?
             OR CAST(t.txn_id AS TEXT) LIKE ?
          ORDER BY t.txn_id DESC
          LIMIT 6
        `)
        .all(pattern, pattern, pattern) as any[];

      for (const tx of txns) {
        const total = Number(tx.txn_total_amount) || 0;
        let typeName = 'Invoice';
        let targetRoute = 'sales';

        if (tx.txn_type === 1 && tx.txn_sub_type === 3) {
          typeName = 'POS Invoice';
          targetRoute = 'sales-pos';
        } else if (tx.txn_type === 1) typeName = 'Sale Invoice';
        else if (tx.txn_type === 2) {
          typeName = 'Purchase Bill';
          targetRoute = 'purchases';
        } else if (tx.txn_type === 3) {
          typeName = 'Payment In';
          targetRoute = 'banking';
        } else if (tx.txn_type === 4) {
          typeName = 'Payment Out';
          targetRoute = 'banking';
        } else if (tx.txn_type === 101) {
          typeName = 'POS Invoice';
          targetRoute = 'sales-pos';
        }

        results.push({
          id: `txn_${tx.txn_id}`,
          category: 'voucher',
          title: `${typeName} #${tx.txn_ref_number_char || tx.txn_id}`,
          subtitle: `Party: ${tx.party_name || 'Cash Sale'} • Date: ${tx.txn_date}`,
          badge: `₹${total.toFixed(2)}`,
          route: targetRoute as any,
          payload: { txnId: tx.txn_id },
        });
      }
    } catch (err) {
      console.error('[SearchRepo] Error querying vouchers:', err);
    }

    return results;
  }

  public getDefaultActions(): SearchResultItem[] {
    return [
      {
        id: 'act_new_sale',
        category: 'action',
        title: '+ New Sale Invoice',
        subtitle: 'Create standard B2B / B2C tax invoice with GST calculation',
        badge: 'Sales',
        route: 'sales',
      },
      {
        id: 'act_pos_register',
        category: 'action',
        title: 'High-Speed POS Sales',
        subtitle: 'View POS counter sales register, stats, receipts, and history',
        badge: 'Sales',
        route: 'sales-pos',
      },
      {
        id: 'act_open_pos',
        category: 'action',
        title: '+ Open POS Terminal',
        subtitle: 'Fast barcode scanning and rapid counter billing terminal',
        badge: 'POS',
        route: 'pos',
      },
      {
        id: 'act_new_purchase',
        category: 'action',
        title: '+ New Purchase Bill',
        subtitle: 'Record supplier invoice with automatic stock increment',
        badge: 'Purchases',
        route: 'purchases',
      },
      {
        id: 'act_add_party',
        category: 'action',
        title: '+ Add New Party',
        subtitle: 'Register customer or vendor with GSTIN and credit limit',
        badge: 'Parties',
        route: 'parties',
      },
      {
        id: 'act_add_item',
        category: 'action',
        title: '+ Add New Item / Product',
        subtitle: 'Create inventory item with multi-unit conversion and tax slab',
        badge: 'Inventory',
        route: 'items',
      },
      {
        id: 'act_reports',
        category: 'action',
        title: 'Open Reports & Analytics Suite (51)',
        subtitle: 'GSTR-1, GSTR-3B, Profit & Loss, Balance Sheet, Stock Summary',
        badge: 'Reports',
        route: 'reports',
      },
      {
        id: 'act_data_migration',
        category: 'action',
        title: 'Data Portability & Encrypted Backups',
        subtitle: '1-Click Vyapar .vyp migration, Tally XML, Excel exchange, AES-256 vault',
        badge: 'Migration',
        route: 'data-portability',
      },
    ];
  }
}
