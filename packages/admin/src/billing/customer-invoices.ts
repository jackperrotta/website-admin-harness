import type {CustomerInvoice,StripeRecord} from '../../../contracts/src/stripe-billing.ts';
import {installationScope,primary} from '../installation-scope.ts';
import type {CustomerModuleContext,ModuleContext} from '../worker.ts';
import type {BillingService} from './service.ts';
import {fail,id} from './stripe.ts';

export const invoiceStaffGrants = ['billing:invoices:read','billing:invoices:write','billing:invoices:send'] as const;
export const customerInvoiceGrants = ['invoices:read','invoices:pay'] as const;

export async function linkCompany(service:BillingService,context:ModuleContext,companyId:string,customerId:string) {
  const scope=installationScope(context.manifest),db=primary(context.env.DB);
  const result=await db.prepare(`INSERT OR IGNORE INTO billing_company_links(scope,company_scope,company_id,customer_id,linked_by)
    SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM customer_companies WHERE scope=? AND id=?)
    AND EXISTS(SELECT 1 FROM billing_customers WHERE scope=? AND id=?)`)
    .bind(service.scope,scope,companyId,customerId,context.user.id,scope,companyId,service.scope,customerId).run();
  const existing=await db.prepare('SELECT customer_id FROM billing_company_links WHERE scope=? AND company_scope=? AND company_id=?')
    .bind(service.scope,scope,companyId).first<{customer_id:string}>();
  if(!result.meta.changes&&existing?.customer_id!==customerId) return fail(409,'company_link_conflict','Review the company and billing customer. One of the records is missing or already linked.');
  return {companyId,customerId};
}

function summary(record:StripeRecord):CustomerInvoice {
  const {id,label,status,amount,remaining,paid,currency,dueDate,overdue}=record;
  return {id,label,status,amount,remaining,paid,currency,dueDate,overdue};
}

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
function document(invoice:CustomerInvoice,business:string,company:string) {
  const formatter=new Intl.NumberFormat('en',{style:'currency',currency:invoice.currency});
  const money=(amount:number)=>formatter.format(amount/10**(formatter.resolvedOptions().maximumFractionDigits??2));
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Invoice summary</title>
    <main><h1>Invoice ${escape(invoice.label)}</h1><p>${escape(business)} · ${escape(company)}</p>
    <dl><dt>Status</dt><dd>${escape(invoice.status)}</dd><dt>Due date</dt><dd>${escape(invoice.dueDate??'—')}</dd>
    <dt>Total</dt><dd>${escape(money(invoice.amount))}</dd><dt>Paid</dt><dd>${escape(money(invoice.paid))}</dd>
    <dt>Balance</dt><dd>${escape(money(invoice.remaining))}</dd></dl></main></html>`,{headers:{'content-type':'text/html; charset=utf-8','x-robots-tag':'noindex'}});
}

export async function customerInvoices(service:BillingService,context:CustomerModuleContext) {
  if(!service.config.invoiceOnly)return fail(404,'portal_invoices_disabled','Company invoices are unavailable.');
  const match=context.path.match(/^\/([A-Za-z0-9_]+)(?:\/(pay|document|pdf))?$/);
  const invoiceId=match?.[1];
  const action=match?.[2];
  if((context.path!=='/'&&!id(invoiceId,'in'))||context.request.method!==(action==='pay'?'POST':'GET'))
    return fail(404,'invoice_route_not_found','Invoice action not found.');
  const grant=action==='pay'||action==='pdf'?'invoices:pay':'invoices:read';
  context.require('invoices:read');
  context.require(grant);
  const db=primary(context.env.DB),scope=installationScope(context.manifest);
  const link=()=>db.prepare('SELECT customer_id FROM billing_company_links WHERE scope=? AND company_scope=? AND company_id=?')
    .bind(service.scope,scope,context.company.id).first<{customer_id:string}>();
  const linked=await link();
  if(!linked) {
    if(context.path==='/')return Response.json({rows:[]});
    return fail(404,'invoice_not_found','Invoice not found.');
  }
  const visibility=service.config.customerInvoiceVisibility==='sent'
    ?' AND EXISTS(SELECT 1 FROM billing_invoice_deliveries d WHERE d.scope=r.scope AND d.invoice_id=r.id AND d.customer_id=r.customer_id)':'';
  const invoices=await db.prepare(`SELECT r.payload FROM billing_records r WHERE r.scope=? AND r.customer_id=? AND r.kind='invoice'
    AND r.status IN ('open','paid','void','uncollectible') AND (? IS NULL OR r.id=?)${visibility} ORDER BY r.updated_at DESC,r.id LIMIT 200`)
    .bind(service.scope,linked.customer_id,invoiceId??null,invoiceId??null).all<{payload:string}>();
  const rows=invoices.results.map(row=>summary(service.invoiceRecord(JSON.parse(row.payload) as StripeRecord)));
  if(context.path==='/'){await context.recheck(grant);return Response.json({rows});}
  const [invoice]=rows;
  if(!invoice)return fail(404,'invoice_not_found','Invoice not found.');
  const response=action==='pay'?Response.json(await service.customerPayLink(invoice.id,linked.customer_id))
    :action==='pdf'?Response.json(await service.invoiceLink(invoice.id,'pdf',linked.customer_id))
    :action==='document'?document(invoice,context.manifest.business.name,context.company.name):Response.json(invoice);
  if((await link())?.customer_id!==linked.customer_id)return fail(404,'invoice_not_found','Invoice not found.');
  await context.recheck('invoices:read');
  if(grant==='invoices:pay')await context.recheck(grant);
  return response;
}
