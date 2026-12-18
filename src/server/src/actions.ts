import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, eq } from "drizzle-orm";
import * as schema from "./schema";

const pct = z.number().min(0).max(100);
const okResponse = z.object({ ok: z.literal(true) });

const serviceOut = z.object({
  id: z.number(),
  name: z.string(),
  plan: z.string(),
  usagePct: z.number(),
  resetAt: z.string().nullable(),
  threshold: z.number(),
  note: z.string(),
  updatedAt: z.string(),
  history: z.array(z.object({ usagePct: z.number(), recordedAt: z.string() })),
});

const machineOut = z.object({
  id: z.number(),
  name: z.string(),
  status: z.enum(["online", "offline", "maintenance"]),
  cpuPct: z.number(),
  memPct: z.number(),
  diskPct: z.number(),
  memUsedGb: z.number().nullable(),
  memTotalGb: z.number().nullable(),
  diskUsedGb: z.number().nullable(),
  diskTotalGb: z.number().nullable(),
  uptimeHours: z.number(),
  note: z.string(),
  updatedAt: z.string(),
  history: z.array(
    z.object({
      cpuPct: z.number(),
      memPct: z.number(),
      diskPct: z.number(),
      recordedAt: z.string(),
    }),
  ),
});

const serviceInput = {
  name: z.string().trim().min(1, "请填写服务名称").max(60),
  plan: z.string().trim().max(60).default(""),
  usagePct: pct.default(0),
  resetAt: z.string().nullable().default(null),
  threshold: pct.default(85),
  note: z.string().trim().max(200).default(""),
};

const machineInput = {
  name: z.string().trim().min(1, "请填写机器名称").max(60),
  status: z.enum(["online", "offline", "maintenance"]).default("online"),
  cpuPct: pct.default(0),
  memPct: pct.default(0),
  diskPct: pct.default(0),
  memUsedGb: z.number().min(0).max(100000).nullable().default(null),
  memTotalGb: z.number().min(0).max(100000).nullable().default(null),
  diskUsedGb: z.number().min(0).max(1000000).nullable().default(null),
  diskTotalGb: z.number().min(0).max(1000000).nullable().default(null),
  uptimeHours: z.number().min(0).max(1000000).default(0),
  note: z.string().trim().max(200).default(""),
};

function parseReset(v: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const Actions = {
  getState: defineAction({
    description: "读取全部 AI 服务额度、历史记录与专用机状态。",
    request: z.object({}),
    response: z.object({ services: z.array(serviceOut), machines: z.array(machineOut) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [svc, logs, mach, mlogs] = await Promise.all([
        db.select().from(schema.services).orderBy(asc(schema.services.id)),
        db.select().from(schema.usageLogs).orderBy(asc(schema.usageLogs.recordedAt)),
        db.select().from(schema.machines).orderBy(asc(schema.machines.id)),
        db.select().from(schema.machineLogs).orderBy(asc(schema.machineLogs.recordedAt)),
      ]);
      return {
        services: svc.map((s) => ({
          id: s.id,
          name: s.name,
          plan: s.plan,
          usagePct: s.usagePct,
          resetAt: s.resetAt ? s.resetAt.toISOString() : null,
          threshold: s.threshold,
          note: s.note,
          updatedAt: s.updatedAt.toISOString(),
          history: logs
            .filter((l) => l.serviceId === s.id)
            .slice(-60)
            .map((l) => ({ usagePct: l.usagePct, recordedAt: l.recordedAt.toISOString() })),
        })),
        machines: mach.map((m) => ({
          id: m.id,
          name: m.name,
          status: m.status,
          cpuPct: m.cpuPct,
          memPct: m.memPct,
          diskPct: m.diskPct,
          memUsedGb: m.memUsedGb,
          memTotalGb: m.memTotalGb,
          diskUsedGb: m.diskUsedGb,
          diskTotalGb: m.diskTotalGb,
          uptimeHours: m.uptimeHours,
          note: m.note,
          updatedAt: m.updatedAt.toISOString(),
          history: mlogs
            .filter((l) => l.machineId === m.id)
            .slice(-60)
            .map((l) => ({
              cpuPct: l.cpuPct,
              memPct: l.memPct,
              diskPct: l.diskPct,
              recordedAt: l.recordedAt.toISOString(),
            })),
        })),
      };
    },
  }),

  addService: defineAction({
    description: "新增一个 AI 服务并记录其当前每周使用率。",
    request: z.object(serviceInput),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const [row] = await db
        .insert(schema.services)
        .values({
          name: args.name,
          plan: args.plan,
          usagePct: args.usagePct,
          resetAt: parseReset(args.resetAt),
          threshold: args.threshold,
          note: args.note,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!row) throw new Error("添加失败，请重试");
      await db.insert(schema.usageLogs).values({ serviceId: row.id, usagePct: args.usagePct, recordedAt: now });
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateService: defineAction({
    description: "编辑 AI 服务的名称、套餐、重置时间与提醒阈值。",
    request: z.object({ id: z.number().int(), ...serviceInput }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      await db
        .update(schema.services)
        .set({
          name: args.name,
          plan: args.plan,
          usagePct: args.usagePct,
          resetAt: parseReset(args.resetAt),
          threshold: args.threshold,
          note: args.note,
          updatedAt: now,
        })
        .where(eq(schema.services.id, args.id));
      await db.insert(schema.usageLogs).values({ serviceId: args.id, usagePct: args.usagePct, recordedAt: now });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  recordUsage: defineAction({
    description: "为某个 AI 服务记录一次新的使用率读数，可同时更新重置时间。",
    request: z.object({
      id: z.number().int(),
      usagePct: pct,
      resetAt: z.string().nullable().default(null),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const set: { usagePct: number; updatedAt: Date; resetAt?: Date | null } = {
        usagePct: args.usagePct,
        updatedAt: now,
      };
      if (args.resetAt) set.resetAt = parseReset(args.resetAt);
      await db.update(schema.services).set(set).where(eq(schema.services.id, args.id));
      await db.insert(schema.usageLogs).values({ serviceId: args.id, usagePct: args.usagePct, recordedAt: now });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteService: defineAction({
    description: "删除一个 AI 服务及其历史记录。",
    request: z.object({ id: z.number().int() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db.delete(schema.usageLogs).where(eq(schema.usageLogs.serviceId, args.id)),
        db.delete(schema.services).where(eq(schema.services.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addMachine: defineAction({
    description: "新增一台专用机并记录其当前运行状态。",
    request: z.object(machineInput),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const [row] = await db
        .insert(schema.machines)
        .values({ ...args, createdAt: now, updatedAt: now })
        .returning();
      if (!row) throw new Error("添加失败，请重试");
      await db.insert(schema.machineLogs).values({
        machineId: row.id,
        cpuPct: args.cpuPct,
        memPct: args.memPct,
        diskPct: args.diskPct,
        recordedAt: now,
      });
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateMachine: defineAction({
    description: "更新专用机的 CPU、内存、磁盘、在线时长与状态，并留一条历史快照。",
    request: z.object({ id: z.number().int(), ...machineInput }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const { id, ...rest } = args;
      await db.update(schema.machines).set({ ...rest, updatedAt: now }).where(eq(schema.machines.id, id));
      await db.insert(schema.machineLogs).values({
        machineId: id,
        cpuPct: args.cpuPct,
        memPct: args.memPct,
        diskPct: args.diskPct,
        recordedAt: now,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteMachine: defineAction({
    description: "删除一台专用机及其历史记录。",
    request: z.object({ id: z.number().int() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db.delete(schema.machineLogs).where(eq(schema.machineLogs.machineId, args.id)),
        db.delete(schema.machines).where(eq(schema.machines.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  loadExample: defineAction({
    description: "载入一组带「示例」标记的演示服务与机器，可随时一键清空。",
    request: z.object({}),
    response: okResponse,
    async handler(ctx): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const now = Date.now();
      const day = 24 * 3600 * 1000;
      const examples = [
        { name: "示例 · 大模型 A", plan: "Pro 周额度", usagePct: 88, resetIn: 1.4, history: [12, 28, 41, 55, 63, 74, 88] },
        { name: "示例 · 编程助手 B", plan: "Team 周额度", usagePct: 46, resetIn: 3.2, history: [5, 14, 22, 30, 38, 46] },
        { name: "示例 · 生图服务 C", plan: "标准版", usagePct: 71, resetIn: 5.6, history: [20, 35, 48, 59, 71] },
      ];
      for (const ex of examples) {
        const [row] = await db
          .insert(schema.services)
          .values({
            name: ex.name,
            plan: ex.plan,
            usagePct: ex.usagePct,
            resetAt: new Date(now + ex.resetIn * day),
            threshold: 85,
            note: "示例数据，可删除或一键清空",
            createdAt: new Date(now),
            updatedAt: new Date(now),
          })
          .returning();
        if (!row) continue;
        const start = now - (ex.history.length - 1) * day;
        await db.insert(schema.usageLogs).values(
          ex.history.map((v, i) => ({
            serviceId: row.id,
            usagePct: v,
            recordedAt: new Date(start + i * day),
          })),
        );
      }
      const [m] = await db
        .insert(schema.machines)
        .values({
          name: "示例 · 专用机 01",
          status: "online",
          cpuPct: 37,
          memPct: 62,
          diskPct: 48,
          memUsedGb: 9.9,
          memTotalGb: 16,
          diskUsedGb: 96,
          diskTotalGb: 200,
          uptimeHours: 312,
          note: "示例数据，可删除或一键清空",
          createdAt: new Date(now),
          updatedAt: new Date(now),
        })
        .returning();
      if (m) {
        const snaps = [
          [22, 55, 46],
          [48, 60, 47],
          [31, 58, 47],
          [65, 66, 48],
          [37, 62, 48],
        ] as const;
        await db.insert(schema.machineLogs).values(
          snaps.map((s, i) => ({
            machineId: m.id,
            cpuPct: s[0],
            memPct: s[1],
            diskPct: s[2],
            recordedAt: new Date(now - (snaps.length - 1 - i) * day),
          })),
        );
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  clearAll: defineAction({
    description: "清空全部服务、机器与历史记录。",
    request: z.object({}),
    response: okResponse,
    async handler(ctx): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db.delete(schema.usageLogs),
        db.delete(schema.services),
        db.delete(schema.machineLogs),
        db.delete(schema.machines),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
