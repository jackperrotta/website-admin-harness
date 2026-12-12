CREATE TABLE billing_company_links (
  scope TEXT NOT NULL, company_scope TEXT NOT NULL, company_id TEXT NOT NULL, customer_id TEXT NOT NULL,
  linked_by TEXT NOT NULL, linked_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(scope,company_scope,company_id), UNIQUE(scope,customer_id),
  FOREIGN KEY(company_scope,company_id) REFERENCES customer_companies(scope,id),
  FOREIGN KEY(scope,customer_id) REFERENCES billing_customers(scope,id)
);

CREATE TABLE billing_invoice_deliveries (
  scope TEXT NOT NULL, invoice_id TEXT NOT NULL, customer_id TEXT NOT NULL, confirmed_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(scope,invoice_id), FOREIGN KEY(scope,customer_id) REFERENCES billing_customers(scope,id)
);
