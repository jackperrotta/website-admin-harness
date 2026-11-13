CREATE TABLE email_reply_threads (
 site_id TEXT NOT NULL,enrollment_id TEXT NOT NULL,contact_id TEXT NOT NULL,email_key TEXT NOT NULL,
 token_hash TEXT NOT NULL,token_cipher TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,
 PRIMARY KEY(site_id,enrollment_id),UNIQUE(site_id,token_hash)
);
CREATE INDEX email_reply_expiry ON email_reply_threads(site_id,expires_at);
CREATE TABLE email_reply_jobs (
 site_id TEXT NOT NULL,job_id TEXT NOT NULL,enrollment_id TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(site_id,job_id)
);
CREATE TABLE email_reply_receipts (
 site_id TEXT NOT NULL,id TEXT NOT NULL,enrollment_id TEXT NOT NULL,fingerprint TEXT NOT NULL,
 outcome TEXT NOT NULL,created_at INTEGER NOT NULL,forwarded_at INTEGER,forward_lease TEXT,forward_lease_until INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(site_id,id)
);
CREATE INDEX email_reply_receipts_time ON email_reply_receipts(site_id,created_at);

CREATE TABLE email_scheduler_ticks(site_id TEXT NOT NULL,nonce TEXT NOT NULL,created_at INTEGER NOT NULL,completed_at INTEGER,PRIMARY KEY(site_id,nonce));
CREATE TABLE email_dispatches(site_id TEXT NOT NULL,job_id TEXT NOT NULL,state TEXT NOT NULL,provider_message_id TEXT,created_at INTEGER NOT NULL,PRIMARY KEY(site_id,job_id));
