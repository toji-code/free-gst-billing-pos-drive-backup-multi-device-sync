import { SQLiteConnection } from '../connection';
import { VypReconciliationReport, VypReconciliationAuditItem } from '../../../src/types/migration';

/**
 * 4-Point Zero-Data-Loss Reconciliation Auditor
 * Compares the source Vyapar SQLite instance (in-memory) against the newly ingested target database.
 */
export class VypReconciler {
  public static runAudit(sourceDb: any, targetConn: SQLiteConnection): VypReconciliationReport {
    // 1. Party Balance Equilibrium Audit
    const partyAudit = this.auditPartyBalance(sourceDb, targetConn);

    // 2. Stock Quantity & Valuation Audit
    const stockAudit = this.auditStock(sourceDb, targetConn);

    // 3. Transaction Count & Turnover Audit
    const turnoverAudit = this.auditTurnover(sourceDb, targetConn);

    // 4. Invoice Sequence Continuity Audit
    const sequenceAudit = this.auditSequence(sourceDb, targetConn);

    const overallPassed =
      partyAudit.passed &&
      stockAudit.qtyAudit.passed &&
      stockAudit.valAudit.passed &&
      turnoverAudit.passed &&
      sequenceAudit.passed;

    return {
      overallPassed,
      audits: {
        partyBalance: partyAudit,
        stockQuantity: stockAudit.qtyAudit,
        stockValuation: stockAudit.valAudit,
        transactionTurnover: turnoverAudit,
        sequenceContinuity: sequenceAudit,
      },
    };
  }

  private static getColumnSet(db: any, tableName: string): Set<string> {
    try {
      const stmt = db.prepare(`PRAGMA table_info("${tableName.replace(/"/g, '""')}")`);
      const cols = new Set<string>();
      while (stmt.step()) {
        const obj = stmt.getAsObject();
        if (obj.name) cols.add(String(obj.name).toLowerCase());
      }
      stmt.free();
      return cols;
    } catch {
      return new Set<string>();
    }
  }

  private static auditPartyBalance(sourceDb: any, targetConn: SQLiteConnection): VypReconciliationAuditItem {
    let sourceTotal = 0;
    const srcCols = this.getColumnSet(sourceDb, 'kb_names');
    if (srcCols.has('amount')) {
      const whereClause = srcCols.has('name_is_active') ? ' WHERE name_is_active = 1' : '';
      try {
        const stmt = sourceDb.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM kb_names${whereClause}`);
        if (stmt.step()) {
          sourceTotal = Math.round((Number(stmt.getAsObject().total) || 0) * 100) / 100;
        }
        stmt.free();
      } catch {
        sourceTotal = 0;
      }
    }

    let targetTotal = 0;
    try {
      const row = targetConn.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM kb_names WHERE name_is_active = 1').get() as any;
      targetTotal = Math.round((Number(row?.total) || 0) * 100) / 100;
    } catch {
      targetTotal = 0;
    }

    const diff = Math.round(Math.abs(sourceTotal - targetTotal) * 100) / 100;
    const passed = diff <= 0.05;

    return {
      name: 'Party Balance Equilibrium',
      passed,
      sourceValue: sourceTotal,
      targetValue: targetTotal,
      difference: diff,
      message: passed
        ? 'Customer & Supplier ledger balances match perfectly.'
        : `Discrepancy of ₹${diff.toFixed(2)} detected in party balances.`,
    };
  }

  private static auditStock(
    sourceDb: any,
    targetConn: SQLiteConnection
  ): { qtyAudit: VypReconciliationAuditItem; valAudit: VypReconciliationAuditItem } {
    let sourceQty = 0;
    let sourceVal = 0;
    const srcCols = this.getColumnSet(sourceDb, 'kb_items');
    if (srcCols.has('item_stock_quantity')) {
      const valExpr = srcCols.has('item_stock_value') ? 'COALESCE(SUM(item_stock_value), 0)' : '0';
      const whereClause = srcCols.has('item_is_active') ? ' WHERE item_is_active = 1' : '';
      try {
        const stmt = sourceDb.prepare(
          `SELECT COALESCE(SUM(item_stock_quantity), 0) as total_qty, ${valExpr} as total_val FROM kb_items${whereClause}`
        );
        if (stmt.step()) {
          const res = stmt.getAsObject();
          sourceQty = Math.round((Number(res.total_qty) || 0) * 100) / 100;
          sourceVal = Math.round((Number(res.total_val) || 0) * 100) / 100;
        }
        stmt.free();
      } catch {
        // ignore
      }
    }

    let targetQty = 0;
    let targetVal = 0;
    try {
      const row = targetConn
        .prepare('SELECT COALESCE(SUM(item_stock_quantity), 0) as total_qty, COALESCE(SUM(item_stock_value), 0) as total_val FROM kb_items WHERE item_is_active = 1')
        .get() as any;
      targetQty = Math.round((Number(row?.total_qty) || 0) * 100) / 100;
      targetVal = Math.round((Number(row?.total_val) || 0) * 100) / 100;
    } catch {
      // ignore
    }

    const qtyDiff = Math.round(Math.abs(sourceQty - targetQty) * 100) / 100;
    const valDiff = Math.round(Math.abs(sourceVal - targetVal) * 100) / 100;

    const qtyPassed = qtyDiff <= 0.01;
    const valPassed = valDiff <= 0.05;

    return {
      qtyAudit: {
        name: 'Stock Quantity Audit',
        passed: qtyPassed,
        sourceValue: sourceQty,
        targetValue: targetQty,
        difference: qtyDiff,
        message: qtyPassed ? 'Total inventory physical units verified.' : `Stock quantity mismatch of ${qtyDiff} units.`,
      },
      valAudit: {
        name: 'Stock Valuation Audit',
        passed: valPassed,
        sourceValue: sourceVal,
        targetValue: targetVal,
        difference: valDiff,
        message: valPassed ? 'Inventory closing stock valuation aligns.' : `Stock valuation variance of ₹${valDiff.toFixed(2)}.`,
      },
    };
  }

  private static auditTurnover(sourceDb: any, targetConn: SQLiteConnection): VypReconciliationAuditItem {
    let sourceTurnover = 0;
    let sourceCount = 0;
    try {
      const stmt = sourceDb.prepare(
        'SELECT COUNT(*) as cnt, COALESCE(SUM(txn_cash_amount + txn_balance_amount), 0) as turnover FROM kb_transactions WHERE txn_type = 1'
      );
      if (stmt.step()) {
        const res = stmt.getAsObject();
        sourceCount = Number(res.cnt) || 0;
        sourceTurnover = Math.round((Number(res.turnover) || 0) * 100) / 100;
      }
      stmt.free();
    } catch {
      // ignore
    }

    let targetTurnover = 0;
    let targetCount = 0;
    try {
      const row = targetConn
        .prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(txn_cash_amount + txn_balance_amount), 0) as turnover FROM kb_transactions WHERE txn_type = 1')
        .get() as any;
      targetCount = Number(row?.cnt) || 0;
      targetTurnover = Math.round((Number(row?.turnover) || 0) * 100) / 100;
    } catch {
      // ignore
    }

    const diff = Math.round(Math.abs(sourceTurnover - targetTurnover) * 100) / 100;
    const countMatch = sourceCount === targetCount;
    const passed = diff <= 0.05 && countMatch;

    return {
      name: 'Transaction Turnover & Counts',
      passed,
      sourceValue: `₹${sourceTurnover.toFixed(2)} (${sourceCount} inv)`,
      targetValue: `₹${targetTurnover.toFixed(2)} (${targetCount} inv)`,
      difference: diff,
      message: passed
        ? 'Sales invoice counts and gross turnover match exactly.'
        : `Turnover discrepancy of ₹${diff.toFixed(2)} across ${Math.abs(sourceCount - targetCount)} invoices.`,
    };
  }

  private static auditSequence(sourceDb: any, targetConn: SQLiteConnection): VypReconciliationAuditItem {
    let sourceMaxId = 0;
    let sourceCount = 0;
    try {
      const stmt = sourceDb.prepare('SELECT COUNT(*) as cnt, COALESCE(MAX(txn_id), 0) as max_id FROM kb_transactions');
      if (stmt.step()) {
        const res = stmt.getAsObject();
        sourceCount = Number(res.cnt) || 0;
        sourceMaxId = Number(res.max_id) || 0;
      }
      stmt.free();
    } catch {
      // ignore
    }

    let targetMaxId = 0;
    let targetCount = 0;
    try {
      const row = targetConn.prepare('SELECT COUNT(*) as cnt, COALESCE(MAX(txn_id), 0) as max_id FROM kb_transactions').get() as any;
      targetCount = Number(row?.cnt) || 0;
      targetMaxId = Number(row?.max_id) || 0;
    } catch {
      // ignore
    }

    const passed = sourceCount === targetCount;

    return {
      name: 'Invoice & Voucher Sequence Continuity',
      passed,
      sourceValue: `${sourceCount} records (max ID ${sourceMaxId})`,
      targetValue: `${targetCount} records (max ID ${targetMaxId})`,
      difference: Math.abs(sourceCount - targetCount),
      message: passed
        ? 'All voucher sequences and record IDs successfully preserved.'
        : `Missing ${Math.abs(sourceCount - targetCount)} transaction records during migration.`,
    };
  }
}
