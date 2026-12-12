CREATE TABLE customer_companies (
  scope TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, reference TEXT,
  PRIMARY KEY(scope,id), UNIQUE(scope,reference)
);
-- statement-breakpoint
CREATE TABLE customer_people (
  scope TEXT NOT NULL, id TEXT NOT NULL, email TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  revision INTEGER NOT NULL DEFAULT 1, salt TEXT NOT NULL, tag TEXT NOT NULL,
  iterations INTEGER NOT NULL, key_bits INTEGER NOT NULL,
  PRIMARY KEY(scope,id), UNIQUE(scope,email)
);
-- statement-breakpoint
CREATE TABLE customer_memberships (
  scope TEXT NOT NULL, company_id TEXT NOT NULL, person_id TEXT NOT NULL,
  grants TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(scope,company_id,person_id),
  FOREIGN KEY(scope,company_id) REFERENCES customer_companies(scope,id),
  FOREIGN KEY(scope,person_id) REFERENCES customer_people(scope,id)
);
-- statement-breakpoint
CREATE INDEX customer_memberships_person ON customer_memberships(scope,person_id,active);
-- statement-breakpoint
CREATE TABLE customer_sessions (
  scope TEXT NOT NULL, digest TEXT NOT NULL, person_id TEXT NOT NULL,
  revision INTEGER NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY(scope,digest),
  FOREIGN KEY(scope,person_id) REFERENCES customer_people(scope,id)
);
-- statement-breakpoint
CREATE INDEX customer_sessions_person ON customer_sessions(scope,person_id);
-- statement-breakpoint
CREATE INDEX customer_sessions_expiry ON customer_sessions(scope,expires_at);
-- statement-breakpoint
CREATE TABLE admin_staff_grants (
  scope TEXT NOT NULL, user_id TEXT NOT NULL, permission TEXT NOT NULL,
  PRIMARY KEY(scope,user_id,permission), FOREIGN KEY(user_id) REFERENCES users(id)
);
-- statement-breakpoint
CREATE TRIGGER admin_staff_grants_revoke AFTER UPDATE OF role,active,email ON users
WHEN NEW.role<>OLD.role OR NEW.active<>OLD.active OR NEW.email<>OLD.email BEGIN
  DELETE FROM admin_staff_grants WHERE user_id=NEW.id;
  UPDATE customer_actions SET revoked_at=unixepoch()
  WHERE issuer=NEW.id AND consumed_at IS NULL AND revoked_at IS NULL;
END;
-- statement-breakpoint
CREATE TABLE customer_actions (
  scope TEXT NOT NULL, id TEXT NOT NULL, digest TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK(purpose IN ('invite','reset')), company_id TEXT,
  email TEXT NOT NULL, person_id TEXT, revision INTEGER, grants TEXT, issuer TEXT,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, consumed_at INTEGER, revoked_at INTEGER,
  PRIMARY KEY(scope,id), UNIQUE(scope,digest),
  FOREIGN KEY(scope,company_id) REFERENCES customer_companies(scope,id)
);
-- statement-breakpoint
CREATE INDEX customer_actions_target ON customer_actions(scope,purpose,email,company_id);
-- statement-breakpoint
CREATE TABLE customer_mail (
  scope TEXT NOT NULL, id TEXT NOT NULL, action_id TEXT NOT NULL, message_cipher TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(scope,id), FOREIGN KEY(scope,action_id) REFERENCES customer_actions(scope,id)
);
-- statement-breakpoint
CREATE INDEX customer_mail_pending ON customer_mail(scope,status,lease_until);
-- statement-breakpoint
CREATE TABLE customer_completions (
  scope TEXT NOT NULL, action_id TEXT NOT NULL, person_id TEXT NOT NULL, session_digest TEXT,
  salt TEXT, tag TEXT, iterations INTEGER, key_bits INTEGER,
  PRIMARY KEY(scope,action_id), FOREIGN KEY(scope,action_id) REFERENCES customer_actions(scope,id)
);
-- statement-breakpoint
CREATE TRIGGER customer_completion_guard BEFORE INSERT ON customer_completions BEGIN
  SELECT RAISE(ABORT,'customer_action_unavailable') WHERE NOT EXISTS (
    SELECT 1 FROM customer_actions a WHERE a.scope=NEW.scope AND a.id=NEW.action_id
      AND a.revoked_at IS NULL AND a.consumed_at IS NULL AND a.expires_at>unixepoch()
      AND (
        (a.purpose='reset' AND a.person_id=NEW.person_id AND NEW.salt IS NOT NULL AND EXISTS (
          SELECT 1 FROM customer_people p WHERE p.scope=a.scope AND p.id=a.person_id
            AND p.email=a.email AND p.revision=a.revision AND p.active=1))
        OR (a.purpose='invite' AND EXISTS (
          SELECT 1 FROM users u WHERE u.id=a.issuer AND u.active=1 AND (u.role='owner' OR EXISTS (
            SELECT 1 FROM admin_staff_grants g WHERE g.scope=a.scope AND g.user_id=u.id AND g.permission='customer-contacts:manage')))
          AND (
            (NEW.salt IS NOT NULL AND NOT EXISTS (SELECT 1 FROM customer_people p WHERE p.scope=a.scope AND p.email=a.email))
            OR (NEW.salt IS NULL AND EXISTS (
              SELECT 1 FROM customer_people p JOIN customer_sessions s ON s.scope=p.scope AND s.person_id=p.id
              WHERE p.scope=a.scope AND p.id=NEW.person_id AND p.email=a.email AND p.active=1
                AND p.revision=s.revision AND s.digest=NEW.session_digest AND s.expires_at>unixepoch()))
          ) AND NOT EXISTS (
            SELECT 1 FROM customer_memberships m JOIN customer_people p ON p.scope=m.scope AND p.id=m.person_id
            WHERE m.scope=a.scope AND m.company_id=a.company_id AND p.email=a.email AND m.active=1))
      )
  );
END;
-- statement-breakpoint
CREATE TRIGGER customer_completion_apply AFTER INSERT ON customer_completions BEGIN
  INSERT INTO customer_people(scope,id,email,salt,tag,iterations,key_bits)
  SELECT NEW.scope,NEW.person_id,email,NEW.salt,NEW.tag,NEW.iterations,NEW.key_bits
  FROM customer_actions WHERE scope=NEW.scope AND id=NEW.action_id AND purpose='invite' AND NEW.salt IS NOT NULL;
  INSERT INTO customer_memberships(scope,company_id,person_id,grants)
  SELECT NEW.scope,company_id,NEW.person_id,grants FROM customer_actions
  WHERE scope=NEW.scope AND id=NEW.action_id AND purpose='invite'
  ON CONFLICT(scope,company_id,person_id) DO UPDATE SET grants=excluded.grants,active=1;
  UPDATE customer_people SET salt=NEW.salt,tag=NEW.tag,iterations=NEW.iterations,key_bits=NEW.key_bits,revision=revision+1
  WHERE scope=NEW.scope AND id=NEW.person_id AND EXISTS (
    SELECT 1 FROM customer_actions WHERE scope=NEW.scope AND id=NEW.action_id AND purpose='reset');
  DELETE FROM customer_sessions WHERE scope=NEW.scope AND person_id=NEW.person_id AND EXISTS (
    SELECT 1 FROM customer_actions WHERE scope=NEW.scope AND id=NEW.action_id AND purpose='reset');
  UPDATE customer_actions SET consumed_at=unixepoch() WHERE scope=NEW.scope AND id=NEW.action_id;
  INSERT INTO audit(id,actor,action)
  SELECT lower(hex(randomblob(16))),NEW.person_id,CASE purpose
    WHEN 'invite' THEN 'Accepted customer company invitation' ELSE 'Reset customer password and revoked sessions' END
  FROM customer_actions WHERE scope=NEW.scope AND id=NEW.action_id;
  DELETE FROM customer_completions WHERE scope=NEW.scope AND action_id=NEW.action_id;
END;
-- statement-breakpoint
CREATE TABLE customer_artwork (
  scope TEXT NOT NULL, company_id TEXT NOT NULL, id TEXT NOT NULL, person_id TEXT NOT NULL,
  name TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL, object_key TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('uploading','ready','cleanup')), updated_at INTEGER NOT NULL,
  PRIMARY KEY(scope,company_id,id), FOREIGN KEY(scope,company_id) REFERENCES customer_companies(scope,id)
);
-- statement-breakpoint
CREATE INDEX customer_artwork_cleanup ON customer_artwork(scope,state,updated_at);
