CREATE TABLE catalog (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, payload TEXT NOT NULL);
CREATE TABLE tryon_imports (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  fingerprint TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL,
  product_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE tryon_jobs (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL REFERENCES tryon_imports(fingerprint),
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','failed','complete')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  lease TEXT,
  lease_expires BIGINT,
  created_at TEXT NOT NULL
);
CREATE INDEX tryon_jobs_dispatch ON tryon_jobs(status, lease_expires, created_at);
CREATE TABLE tryon_previews (
  product_id TEXT NOT NULL,
  size TEXT NOT NULL,
  color TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  revision TEXT NOT NULL REFERENCES tryon_imports(fingerprint),
  payload TEXT NOT NULL,
  PRIMARY KEY (product_id,size,color,profile_id)
);
CREATE TABLE tryon_settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO tryon_settings VALUES ('paused','false');
