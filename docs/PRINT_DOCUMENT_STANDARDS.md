# BGS Print Document Standards & Governance

Every print template (all 7 Thermal, all 11 Regular A4/A5, ESC/POS, Payment/Expense Vouchers, and Reports/Statements) **MUST** follow the rules below. Automated firewall tests in `app/tests/print-document-semantics.test.js` enforce these invariants on every `npm test`.

## 1. Document Semantics Contract (`print-document-semantics.ts`)
Templates are **strictly forbidden** from hardcoding party labels (`Billed To`, `Detail of Receiver`), statutory subtitles (`See rule 7`, `Section 31`), copy checkboxes (`Original / Duplicate / Triplicate`), `Customer Signature`, `You Saved`, UPI QR, or `Thank you visit again`. Every template **MUST** consume `getDocumentSemantics(docType)`.

| Document Type | Direction | Title | Left / Primary Box | Right / Secondary Box | Signatures (L / R) | Forbidden Elements |
|---|---|---|---|---|---|---|
| `sale_invoice` / `pos_sale` | `OUTWARD` | `TAX INVOICE` / `BILL OF SUPPLY` | Receiver / Customer | Consignee / Customer Ship-To | Customer Signature / Authorized Signatory | Supplier Bill # |
| `sale_return` | `OUTWARD_RETURN` | `CREDIT NOTE (SALE RETURN)` | Credited To (Customer) | Return Received At (Company) | Customer Acknowledgment / Authorized Signatory | You Saved, UPI QR, Thank You |
| `estimate` / `proforma` / `sale_order` / `delivery_challan` | `OUTWARD_NON_TAX` | Exact non-tax title | Prepared For (Customer) | Ship/Deliver To | Customer Acceptance / Authorized Signatory | Section 31, Copy Checkboxes, You Saved, UPI QR |
| `purchase_bill` | `INWARD` | `PURCHASE VOUCHER` | **Purchased From (Supplier / Vendor)** | **Billed & Delivered To (Buyer / Receiver) = Our Company** | Prepared / Verified By / Approved By | `Detail of Receiver` = Supplier, Section 31 (unless RCM), Copy Checkboxes, Customer Signature, Thank You, You Saved, UPI QR, Seller price declaration |
| `purchase_order` | `INWARD_ORDER` | `PURCHASE ORDER` | Vendor / Supplier (Order To) | Deliver To (Buyer / Warehouse) | Prepared By / Authorized Buyer | Tax Invoice, Copy Checkboxes, Received Amount, UPI QR, Thank You, You Saved |
| `purchase_return` | `INWARD_RETURN` | `DEBIT NOTE (PURCHASE RETURN)` | Debited To (Supplier / Vendor) | Returned From (Buyer = Company) | Supplier Acknowledgment / Authorized Signatory | Customer Signature, Thank You, You Saved, UPI QR, Copy Checkboxes |
| `payment_in` | `RECEIPT` | `PAYMENT RECEIPT` | Received From (Payer / Customer) | Received By (Company) | Payer Signature / Authorized Receiver Signatory | Item Table, GST Slab Table, You Saved |
| `payment_out` | `DISBURSEMENT` | `PAYMENT VOUCHER` | Paid To (Supplier / Payee) | Paid By (Company) | Payee Signature / Approved By | Customer Signature, Thank You, You Saved, UPI QR, Item Table |
| `expense` | `DISBURSEMENT` | `EXPENSE VOUCHER` | Paid To / Expense Head | Recorded By (Company) | Prepared By / Approved By | Customer Signature, Thank You, You Saved, UPI QR |
| `report` | `REPORT` | Report Title | Account Of (Statements) | Prepared By (Company) | N/A (Internal / CA Copy) | Customer Signature, Thank You, UPI QR, Original for Recipient |

## 2. Top Company Header Bar Rules
- **Exact 5-line order** (skip any line only when empty; **ZERO PAN card lines anywhere**):
  1. **Company Name** (bold uppercase)
  2. **Full Shop Address** (`street, pincode, state` — deduplicated via `formatShopAddress`)
  3. **Phone Number** (`Ph: ...`)
  4. **Email** (`Email: ...`)
  5. **GSTIN** (`GSTIN: ...`)
- **Spacing:**
  - Thermal outer blank paper margin stays tight (`@page { margin: 0 !important; }`, Electron `marginType: 'none'`, `body { padding: 1.5mm 2mm 2mm; }`).
  - Thermal **inner `.shop-header` bar** uses `padding: 8px 6px 8px 6px;` with `gap: 2px`.
  - Regular A4/A5 **inner `.shop-header` bar** uses `min-height: 68px; padding: 12px 14px 10px 14px;` with `gap: 2px`.

## 3. Pricing, Tax Symmetry & Round-Off Conservation
- Displayed per-item `Rate` / `Price` defaults to **After-GST unit price** (`round2(inclusiveTotal / qty)`), while GST summary tables stay strictly statutory (`Taxable + CGST + SGST/UTGST/IGST + Cess`).
- Intra-state printed bills **MUST** satisfy `|CGST - SGST| === 0.00` (symmetric rounding in `buildHsnTaxMatrix` & `buildSlabSummary`).
- Table `Taxable Value` footer total and summary `Total Amount before Tax` **MUST** read from the exact same canonical value (`doc.hsnMatrix.totalTaxable`).
- Print `Round Off` whenever `|roundOff| >= 0.01`, so `Taxable + Tax + ExtraCharges + RoundOff === Grand Total`.
- `purchase.repo.ts` and `sales.repo.ts` line-item queries **MUST** fall back to `kb_items.item_hsn_sac_code` when `lineitem_hsn_sac_code` is blank.
- `Reverse Charge` renders `'Yes'` / `'No'` (or `'No / ₹0.00'`), never raw `'0'`.

## 4. Standardized Typography (`print-typography.ts`)
- **Thermal (80mm):** `shopName: 16px`, `docTitle: 13px`, `body: 12px`, `tableHeader: 11.5px`, `grandTotal`/`youSaved: 14px`, strict `>= 11px` floor (`0.88×` scale on 58mm).
- **Regular (A4/A5):** `shopName: 18px`, `docTitle: 13px`, `body: 11px`, `tableHeader: 11px` (`10.5px` dense Rule-7 headers), `grandTotal: 13.5px`, strict `>= 10px` floor.
