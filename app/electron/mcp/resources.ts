import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SQLiteConnection } from '../db/connection';
import { CompanyRepository } from '../db/repositories/company.repo';
import { SettingsRepository } from '../db/repositories/settings.repo';
import { GstComplianceRepository } from '../db/repositories/gst-compliance.repo';

export function registerBgsResources(server: McpServer, db: SQLiteConnection): void {
  const companyRepo = new CompanyRepository(db);
  const settingsRepo = new SettingsRepository(db);
  const gstRepo = new GstComplianceRepository(db);

  // 1. Active company profile
  server.registerResource(
    'company_profile',
    'bgs://company/profile',
    {
      title: 'Active Company Profile',
      description: 'Active company metadata, GSTIN, state, registration type, and currency.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const profile = companyRepo.getProfile();
      const settings = settingsRepo.getAll();
      const payload = {
        name: profile?.firm_name || settings.company_name || 'Company',
        gstin: profile?.firm_gstin_number || settings.company_gstin || '',
        state: profile?.firm_state || settings.company_state || '',
        address: profile?.firm_address || settings.company_address || '',
        phone: profile?.firm_phone || settings.company_phone || '',
        email: profile?.firm_email || settings.company_email || '',
        registrationType: settings.tax_composition_scheme === '1' ? 'Composition' : 'Regular GST',
        baseCurrency: settings.base_currency_code || 'INR',
      };
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    }
  );

  // 2. Current month GSTR-3B summary
  server.registerResource(
    'current_month_gstr3b',
    'bgs://gst/current-month-3b',
    {
      title: 'Current Month GSTR-3B Summary',
      description: 'Current calendar month GSTR-3B tax payable, Rule 88A ITC set-off, and RCM cash liability.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const lastDay = new Date(y, now.getMonth() + 1, 0).getDate();
      const startDate = `${y}-${m}-01`;
      const endDate = `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
      const summary = gstRepo.getGSTR3BSummary(startDate, endDate);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify({ period: { startDate, endDate }, summary }, null, 2),
          },
        ],
      };
    }
  );

  // 3. E-Invoice IRN JSON preview by txnId
  server.registerResource(
    'einvoice_preview',
    new ResourceTemplate('bgs://gst/e-invoice-preview/{txnId}', { list: undefined }),
    {
      title: 'E-Invoice IRN JSON Preview',
      description: 'NIC-compliant E-Invoice IRN JSON payload generated read-only for a specific transaction ID.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const txnId = Number(variables?.txnId);
      if (!Number.isFinite(txnId) || txnId <= 0) {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify({ error: `Invalid txnId: ${String(variables?.txnId)}` }, null, 2),
            },
          ],
        };
      }
      try {
        const payload = gstRepo.generateEInvoiceIrnPayload(txnId);
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify(payload, null, 2),
            },
          ],
        };
      } catch (err: any) {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify({ error: err?.message || String(err), txnId }, null, 2),
            },
          ],
        };
      }
    }
  );
}
