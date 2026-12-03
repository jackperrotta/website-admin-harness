CREATE TABLE jobber_forms (
  installation_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  booking_url TEXT NOT NULL,
  booking_enabled INTEGER NOT NULL CHECK (booking_enabled IN (0,1)),
  quote_url TEXT NOT NULL,
  quote_enabled INTEGER NOT NULL CHECK (quote_enabled IN (0,1)),
  PRIMARY KEY (installation_id, site_id)
);
