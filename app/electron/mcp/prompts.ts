import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

function addPrompt(
  server: McpServer,
  name: string,
  config: { title: string; description: string; argsSchema?: z.ZodRawShape },
  handler: (args: any) => Promise<any>
): void {
  (server as any).registerPrompt(name, config, handler);
}

export function registerBgsPrompts(server: McpServer): void {
  // 1. Daily closing brief
  addPrompt(
    server,
    'daily_closing_brief',
    {
      title: 'Daily Closing Brief',
      description:
        'Generates an owner-ready evening closing report combining dashboard KPIs, cash/bank position, and business anomalies.',
    },
    async () => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: [
              'Prepare a concise Daily Closing Brief for the store owner.',
              '1. Call `get_company_profile` and `get_dashboard_summary`.',
              '2. Call `get_cash_and_bank_statement` (accountId=1 for Cash-in-Hand).',
              '3. Call `audit_business_anomalies` for negative stock or negative balance alerts.',
              'Summarize: today/period sales, receivables vs payables, Cash-in-Hand balance, top risks, and 3 concrete action items for tomorrow.',
            ].join('\n'),
          },
        },
      ],
    })
  );

  // 2. Monthly GST filing check
  addPrompt(
    server,
    'monthly_gst_filing_check',
    {
      title: 'Monthly GST Filing Check',
      description:
        'Reconciles GSTR-1, GSTR-3B, Rule 88A ITC set-off, RCM cash-only liability, and anomalies for a target month.',
      argsSchema: {
        month: z.string().describe('Month number 01-12'),
        year: z.string().describe('4-digit year e.g. 2026'),
      },
    },
    async ({ month, year }) => {
      const m = String(month).padStart(2, '0');
      const y = String(year);
      const lastDay = new Date(Number(y), Number(m), 0).getDate();
      const startDate = `${y}-${m}-01`;
      const endDate = `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
      return {
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: [
                `Perform a Monthly GST Filing Readiness Check for ${startDate} to ${endDate}.`,
                `1. Call \`get_gst_return_summary\` with returnType="GSTR1", startDate="${startDate}", endDate="${endDate}".`,
                `2. Call \`get_gst_return_summary\` with returnType="GSTR3B", startDate="${startDate}", endDate="${endDate}".`,
                '3. Call `audit_business_anomalies` to spot any data issues before filing.',
                'Report: outward taxable & tax totals, B2B/B2CL/B2CS/CDNR counts, Rule 88A ITC set-off, RCM cash-only liability, and any reconciliation warnings.',
              ].join('\n'),
            },
          },
        ],
      };
    }
  );

  // 3. Party collection followup
  addPrompt(
    server,
    'party_collection_followup',
    {
      title: 'Party Collection Follow-Up',
      description:
        'Looks up a customer statement and drafts a polite WhatsApp/email payment reminder with exact pending balance and invoice numbers.',
      argsSchema: {
        partyName: z.string().describe('Customer / party name to follow up with'),
      },
    },
    async ({ partyName }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: [
              `Draft a polite payment follow-up message (ready for WhatsApp and email) for "${partyName}".`,
              `1. Call \`get_party_statement\` with partyName="${partyName}" and limit=25.`,
              '2. Extract the exact pending closing balance and recent unpaid invoice numbers/dates.',
              '3. Produce a short, courteous reminder (do NOT send anything externally) with exact amounts and a request to confirm payment date.',
            ].join('\n'),
          },
        },
      ],
    })
  );
}
