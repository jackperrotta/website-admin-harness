CREATE TABLE annotation_sites (
  scope TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, origin TEXT NOT NULL,
  company_id TEXT, revision INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(scope,id), UNIQUE(scope,origin),
  FOREIGN KEY(scope,company_id) REFERENCES customer_companies(scope,id)
);
-- statement-breakpoint
CREATE TABLE website_annotations (
  seq INTEGER PRIMARY KEY, scope TEXT NOT NULL, site_id TEXT NOT NULL, id TEXT NOT NULL,
  company_id TEXT, author_type TEXT NOT NULL CHECK(author_type IN ('staff','customer')),
  author_id TEXT NOT NULL, author_name TEXT NOT NULL, path TEXT NOT NULL, anchor TEXT,
  comment TEXT NOT NULL, created INTEGER NOT NULL DEFAULT (unixepoch()),
  resolved INTEGER NOT NULL DEFAULT 0 CHECK(resolved IN (0,1)),
  UNIQUE(scope,id), FOREIGN KEY(scope,site_id) REFERENCES annotation_sites(scope,id)
);
-- statement-breakpoint
CREATE INDEX annotations_site_inbox ON website_annotations(scope,site_id,resolved,seq);
-- statement-breakpoint
CREATE INDEX annotations_client_count ON website_annotations(scope,author_type,resolved);
