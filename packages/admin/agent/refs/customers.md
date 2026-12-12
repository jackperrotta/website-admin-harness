# Customer accounts and company invoices

Enable the built-in `customers` module in the intended installation’s manifest and apply the additive `0015_customer_accounts.sql` migration. The portal lives at `/customer` on that admin origin. Staff and customer sessions use different host-only cookies and credential stores. In a production installation, keep the existing password pepper, authentication encryption key, account email sender, and owning cron. A Pages installation can drain customer mail via its dedicated account mail Worker using the same manifest. Keep the portal module absent from other installations.

| Staff capability | Access |
| --- | --- |
| Customer companies read | List company accounts and review membership, invitation status and uploaded artwork. |
| Customer contacts manage | Create an account, link its stable advertiser reference, invite contacts, change grants and revoke access. |
| Invoice read | Open the limited staff invoice view. |
| Invoice write | Create and edit drafts and finalize a reviewed invoice. |
| Invoice send | Send a finalized invoice. |
| Billing connection manage | Credential setup, provider mode, health and recovery. |

The local owner grants staff permissions in **Users & access**, with password confirmation. Customer permissions are per membership. Artwork contacts can upload private files. Invoice readers see only their company’s published invoice summaries. Contacts with both invoice read and pay permissions can open hosted payment and official provider PDF links. Previously shared provider URLs remain subject to Stripe’s own link lifecycle.

Staff create a company with an optional reviewed stable record ID. Review duplicate and ambiguous advertiser matches before linking. Staff must invite an individual at their actual address. New customers choose a password when accepting. Existing customers sign in to accept a membership invitation. Resending replaces the previous token, and revocation takes effect on the next protected request. Email submitted means provider acceptance. Verify actual inbox delivery with an approved recipient. A customer receiving no mail can request a new reset or ask staff to resend an invitation.

Set `CUSTOMER_ARTWORK_ENABLED=1` only with a private installation-owned `ASSET_STORE`. The endpoint accepts PDF, PNG and JPEG files up to 10 MB. Use a stable retry ID for an upload. Staff download files as attachments. The scheduler clears abandoned uploads and expired customer sessions. Back up D1 and include the scoped R2 keys in the installation’s existing private recovery procedure.

## Stripe invoice-only mode

Confirm the business’s invoice system of record. When using Stripe, apply the base billing migrations and `modules/billing/migrations/0016_billing_company_accounts.sql` after the customer schema. Existing installations should preserve migration filenames and use a reviewed unused sequence number for new migrations when their local sequence differs.

With `createStripeBilling`, set `invoiceOnly: true`, `invoiceTimezone` to the business’s IANA timezone, `prices: []`, and `customerInvoiceVisibility` to `finalized` or `sent`. The owner can configure these through **Billing Settings** with `createManagedStripeBilling`. Calendar dates run through the end of the selected day in the configured timezone. Historical invoices retain the provider’s due timestamp. In-flight and previously saved relative-date drafts continue to issue from their original terms.

In **Billing → Customers → Link company**, review the local company ID, Stripe customer, test/live mode, email and historical invoices. A Stripe customer can be linked to one company in that account and mode. In sent-only mode, signed `invoice.sent` events and accepted explicit sends provide visibility evidence. Invoice-only setup needs account verification, a matching webhook and scheduler. The webhook configuration covers invoice events, and reconciliation uses the invoice endpoint. Use the restricted key and account policy appropriate to the approved provider scope.

Keep live billing writes disabled until sandbox acceptance, review of a representative invoice, and explicit installation approval. Use the live-write switch to pause new staff billing operations while keeping reconciliation. Removing the customer module closes portal access while keeping staff billing and outstanding Stripe invoices intact. Verify with distinct contacts and companies in isolated preview before sending any real invitation.
