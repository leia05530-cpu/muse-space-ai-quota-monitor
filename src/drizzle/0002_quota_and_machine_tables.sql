DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT '',
  usage_pct REAL NOT NULL DEFAULT 0,
  reset_at INTEGER,
  threshold REAL NOT NULL DEFAULT 85,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id INTEGER NOT NULL,
  usage_pct REAL NOT NULL,
  recorded_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE machines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'online',
  cpu_pct REAL NOT NULL DEFAULT 0,
  mem_pct REAL NOT NULL DEFAULT 0,
  disk_pct REAL NOT NULL DEFAULT 0,
  mem_used_gb REAL,
  mem_total_gb REAL,
  disk_used_gb REAL,
  disk_total_gb REAL,
  uptime_hours REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE machine_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  machine_id INTEGER NOT NULL,
  cpu_pct REAL NOT NULL,
  mem_pct REAL NOT NULL,
  disk_pct REAL NOT NULL,
  recorded_at INTEGER NOT NULL
);
