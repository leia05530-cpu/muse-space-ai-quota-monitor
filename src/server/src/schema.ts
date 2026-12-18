import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const services = sqliteTable("services", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  plan: text("plan").notNull().default(""),
  usagePct: real("usage_pct").notNull().default(0),
  resetAt: integer("reset_at", { mode: "timestamp_ms" }),
  threshold: real("threshold").notNull().default(85),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const usageLogs = sqliteTable("usage_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  serviceId: integer("service_id").notNull(),
  usagePct: real("usage_pct").notNull(),
  recordedAt: integer("recorded_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const machines = sqliteTable("machines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  status: text("status", { enum: ["online", "offline", "maintenance"] }).notNull().default("online"),
  cpuPct: real("cpu_pct").notNull().default(0),
  memPct: real("mem_pct").notNull().default(0),
  diskPct: real("disk_pct").notNull().default(0),
  memUsedGb: real("mem_used_gb"),
  memTotalGb: real("mem_total_gb"),
  diskUsedGb: real("disk_used_gb"),
  diskTotalGb: real("disk_total_gb"),
  uptimeHours: real("uptime_hours").notNull().default(0),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const machineLogs = sqliteTable("machine_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  machineId: integer("machine_id").notNull(),
  cpuPct: real("cpu_pct").notNull(),
  memPct: real("mem_pct").notNull(),
  diskPct: real("disk_pct").notNull(),
  recordedAt: integer("recorded_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
