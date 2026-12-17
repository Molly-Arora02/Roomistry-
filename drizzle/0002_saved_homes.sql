CREATE TABLE saved_homes (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL,
 data TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE INDEX saved_homes_owner_idx ON saved_homes(owner,created_at);
