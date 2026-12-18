import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Service = State["services"][number];
type Machine = State["machines"][number];

const inputCls =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
const labelCls = "block text-xs font-medium text-[var(--dim)] mb-1";
const btnPrimary =
  "rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50";
const btnGhost =
  "rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)] disabled:opacity-50";
const btnDanger =
  "rounded-lg border border-[var(--danger)] px-3 py-2 text-sm font-medium text-[var(--danger)] disabled:opacity-50";

function levelColor(pct: number, threshold: number): string {
  if (pct >= threshold) return "var(--danger)";
  if (pct >= threshold - 15) return "var(--warn)";
  return "var(--ok)";
}

function fmtPct(v: number): string {
  return `${Math.round(v * 10) / 10}%`;
}

function countdown(resetAt: string | null, now: number): string {
  if (!resetAt) return "未设置重置时间";
  const diff = new Date(resetAt).getTime() - now;
  const when = new Date(resetAt).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  if (diff <= 0) return `已到重置时间（${when}），记得更新读数`;
  const mins = Math.floor(diff / 60000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  const rel = d > 0 ? `${d} 天 ${h} 小时` : h > 0 ? `${h} 小时 ${m} 分` : `${m} 分钟`;
  return `${rel}后重置 · ${when}`;
}

function fmtUptime(hours: number): string {
  if (hours < 24) return `${Math.round(hours * 10) / 10} 小时`;
  const d = Math.floor(hours / 24);
  const h = Math.round(hours % 24);
  return h > 0 ? `${d} 天 ${h} 小时` : `${d} 天`;
}

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function Bar({ pct, threshold }: { pct: number; threshold?: number }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div className="relative h-3 overflow-visible rounded-full bg-[var(--surface2)] border border-[var(--border)]">
      <div
        className="h-full rounded-full transition-all"
        style={{ width: `${clamped}%`, background: levelColor(pct, threshold ?? 85) }}
      />
      {threshold !== undefined && (
        <div
          aria-hidden
          className="absolute -top-1 -bottom-1 w-0.5 bg-[var(--danger)]"
          style={{ left: `${threshold}%` }}
          title={`提醒阈值 ${threshold}%`}
        />
      )}
    </div>
  );
}

function Sparkline({
  points,
  threshold,
  color,
  label,
}: {
  points: number[];
  threshold?: number;
  color: string;
  label: string;
}) {
  const w = 300;
  const h = 64;
  if (points.length === 0) return null;
  const x = (i: number) => (points.length === 1 ? w / 2 : (i / (points.length - 1)) * (w - 8) + 4);
  const y = (v: number) => h - 4 - (Math.max(0, Math.min(100, v)) / 100) * (h - 8);
  const line = points.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const area = `4,${h - 4} ${line} ${x(points.length - 1)},${h - 4}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={label} preserveAspectRatio="none" style={{ height: 64 }}>
      <polygon points={area} fill={color} opacity={0.14} />
      {threshold !== undefined && (
        <line x1={0} x2={w} y1={y(threshold)} y2={y(threshold)} stroke="var(--danger)" strokeDasharray="5 4" strokeWidth={1} />
      )}
      <polyline points={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {points.map((v, i) => (
        <circle key={i} cx={x(i)} cy={y(v)} r={i === points.length - 1 ? 3.5 : 2} fill={color} />
      ))}
    </svg>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className={labelCls}>{label}</span>
      {children}
    </div>
  );
}

function num(v: string, fallback = 0): number {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}
function numOrNull(v: string): number | null {
  if (!v.trim()) return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

interface ServiceDraft {
  name: string;
  plan: string;
  usagePct: string;
  resetAt: string;
  threshold: string;
  note: string;
}

function ServiceForm({
  initial,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
}: {
  initial: ServiceDraft;
  submitLabel: string;
  pending: boolean;
  onSubmit: (d: ServiceDraft) => void;
  onCancel: () => void;
}) {
  const [d, setD] = useState(initial);
  const [error, setError] = useState("");
  const set = (k: keyof ServiceDraft) => (e: { target: { value: string } }) =>
    setD((prev) => ({ ...prev, [k]: e.target.value }));
  const handle = (e: FormEvent) => {
    e.preventDefault();
    if (!d.name.trim()) {
      setError("请填写服务名称");
      return;
    }
    const pct = num(d.usagePct, NaN);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      setError("使用率请填 0–100 之间的数字");
      return;
    }
    onSubmit(d);
  };
  return (
    <form onSubmit={handle} className="grid grid-cols-2 gap-3">
      <div className="col-span-2 sm:col-span-1">
        <Field label="服务名称 *">
          <input {...FIELDS.addService.name} aria-label="服务名称" className={inputCls} value={d.name} onChange={set("name")} placeholder="如：某大模型 / 编程助手" />
        </Field>
      </div>
      <div className="col-span-2 sm:col-span-1">
        <Field label="套餐 / 额度类型">
          <input {...FIELDS.addService.plan} aria-label="套餐或额度类型" className={inputCls} value={d.plan} onChange={set("plan")} placeholder="如：Pro 周额度" />
        </Field>
      </div>
      <Field label="当前每周使用率 % *">
        <input {...FIELDS.addService.usagePct} aria-label="当前每周使用率百分比" className={`${inputCls} mono`} value={d.usagePct} onChange={set("usagePct")} placeholder="0–100" inputMode="decimal" />
      </Field>
      <Field label="提醒阈值 %">
        <input {...FIELDS.addService.threshold} aria-label="提醒阈值百分比" className={`${inputCls} mono`} value={d.threshold} onChange={set("threshold")} inputMode="decimal" />
      </Field>
      <div className="col-span-2">
        <Field label="下次重置时间">
          <input aria-label="下次重置时间" type="datetime-local" className={`${inputCls} mono`} value={d.resetAt} onChange={set("resetAt")} />
        </Field>
      </div>
      <div className="col-span-2">
        <Field label="备注">
          <input {...FIELDS.addService.note} aria-label="备注" className={inputCls} value={d.note} onChange={set("note")} placeholder="可选，不填账号与密钥" />
        </Field>
      </div>
      {error && <p role="alert" className="col-span-2 text-sm text-[var(--danger)]">{error}</p>}
      <div className="col-span-2 flex gap-2">
        <button type="submit" className={btnPrimary} disabled={pending}>{pending ? "保存中…" : submitLabel}</button>
        <button type="button" className={btnGhost} onClick={onCancel}>取消</button>
      </div>
    </form>
  );
}

function draftFromService(s: Service): ServiceDraft {
  return {
    name: s.name,
    plan: s.plan,
    usagePct: String(s.usagePct),
    resetAt: toLocalInput(s.resetAt),
    threshold: String(s.threshold),
    note: s.note,
  };
}
function payloadFromDraft(d: ServiceDraft) {
  return {
    name: d.name.trim(),
    plan: d.plan.trim(),
    usagePct: num(d.usagePct),
    resetAt: d.resetAt ? new Date(d.resetAt).toISOString() : null,
    threshold: Math.max(1, Math.min(100, num(d.threshold, 85))),
    note: d.note.trim(),
  };
}

function ServiceCard({ s, now, onError }: { s: Service; now: number; onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"none" | "record" | "edit" | "delete">("none");
  const [recPct, setRecPct] = useState(String(s.usagePct));
  const [recReset, setRecReset] = useState(toLocalInput(s.resetAt));
  const [recError, setRecError] = useState("");
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const fail = (e: unknown) => onError(e instanceof Error ? e.message : "操作失败，请重试");

  const record = useMutation({
    mutationFn: () =>
      api.recordUsage({
        id: s.id,
        usagePct: num(recPct),
        resetAt: recReset ? new Date(recReset).toISOString() : null,
      }),
    onSuccess: () => setMode("none"),
    onError: fail,
    onSettled: invalidate,
  });
  const update = useMutation({
    mutationFn: (d: ServiceDraft) => api.updateService({ id: s.id, ...payloadFromDraft(d) }),
    onSuccess: () => setMode("none"),
    onError: fail,
    onSettled: invalidate,
  });
  const del = useMutation({
    mutationFn: () => api.deleteService({ id: s.id }),
    onError: fail,
    onSettled: invalidate,
  });

  const over = s.usagePct >= s.threshold;
  const near = !over && s.usagePct >= s.threshold - 15;
  const color = levelColor(s.usagePct, s.threshold);

  return (
    <article
      className="rounded-[var(--radius)] border bg-[var(--surface)] p-4"
      style={{ borderColor: over ? "var(--danger)" : "var(--border)" }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-[var(--text)]">{s.name}</h3>
          <p className="text-xs text-[var(--dim)]">
            {[s.plan, `阈值 ${fmtPct(s.threshold)}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="text-right shrink-0">
          <div className="mono text-3xl font-bold leading-none" style={{ color }}>{fmtPct(s.usagePct)}</div>
          <div className="mt-1 text-xs" style={{ color: over || near ? color : "var(--dim)" }}>
            {over ? "⚠ 已达提醒阈值" : near ? "接近阈值" : `剩余 ${fmtPct(100 - s.usagePct)}`}
          </div>
        </div>
      </div>

      <div className="mt-3">
        <Bar pct={s.usagePct} threshold={s.threshold} />
        <div className="mt-1 flex justify-between text-[11px] text-[var(--dim)] mono">
          <span>0%</span>
          <span style={{ color: "var(--danger)" }}>{fmtPct(s.threshold)} 提醒线</span>
          <span>100%</span>
        </div>
      </div>

      <p className="mt-2 text-sm text-[var(--text)]">🕐 {countdown(s.resetAt, now)}</p>
      {s.note && <p className="mt-1 text-xs text-[var(--dim)]">{s.note}</p>}

      {s.history.length > 1 && (
        <div className="mt-3">
          <Sparkline
            points={s.history.map((h) => h.usagePct)}
            threshold={s.threshold}
            color={color}
            label={`${s.name} 使用率历史曲线，共 ${s.history.length} 次记录`}
          />
          <p className="text-[11px] text-[var(--dim)]">
            历史 {s.history.length} 次记录 · 最近更新{" "}
            {new Date(s.updatedAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
          </p>
        </div>
      )}

      {mode === "none" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} onClick={() => { setRecPct(String(s.usagePct)); setRecReset(toLocalInput(s.resetAt)); setMode("record"); }}>
            记录用量
          </button>
          <button type="button" className={btnGhost} onClick={() => setMode("edit")}>编辑</button>
          <button type="button" className={btnGhost} aria-label={`删除 ${s.name}`} onClick={() => setMode("delete")}>删除</button>
        </div>
      )}

      {mode === "record" && (
        <form
          className="mt-3 grid grid-cols-2 gap-3 rounded-lg bg-[var(--surface2)] p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const v = num(recPct, NaN);
            if (!Number.isFinite(v) || v < 0 || v > 100) {
              setRecError("使用率请填 0–100 之间的数字");
              return;
            }
            setRecError("");
            record.mutate();
          }}
        >
          <Field label="新的使用率 % *">
            <input {...FIELDS.recordUsage.usagePct} aria-label="新的使用率百分比" step="any" className={`${inputCls} mono`} value={recPct} onChange={(e) => setRecPct(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="重置时间（如有变化）">
            <input aria-label="重置时间" type="datetime-local" className={`${inputCls} mono`} value={recReset} onChange={(e) => setRecReset(e.target.value)} />
          </Field>
          <div className="col-span-2">
            <input
              aria-label="使用率滑杆"
              {...FIELDS.recordUsage.usagePct}
              type="range"
              step={1}
              className="w-full accent-[var(--accent)]"
              value={Math.max(0, Math.min(100, num(recPct)))}
              onChange={(e) => setRecPct(e.target.value)}
            />
          </div>
          {recError && <p role="alert" className="col-span-2 text-sm text-[var(--danger)]">{recError}</p>}
          <div className="col-span-2 flex gap-2">
            <button type="submit" className={btnPrimary} disabled={record.isPending}>{record.isPending ? "保存中…" : "保存读数"}</button>
            <button type="button" className={btnGhost} onClick={() => setMode("none")}>取消</button>
          </div>
        </form>
      )}

      {mode === "edit" && (
        <div className="mt-3 rounded-lg bg-[var(--surface2)] p-3">
          <ServiceForm
            initial={draftFromService(s)}
            submitLabel="保存修改"
            pending={update.isPending}
            onSubmit={(d) => update.mutate(d)}
            onCancel={() => setMode("none")}
          />
        </div>
      )}

      {mode === "delete" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface2)] p-3">
          <span className="text-sm text-[var(--text)]">删除「{s.name}」及历史记录？</span>
          <button type="button" className={btnDanger} disabled={del.isPending} onClick={() => del.mutate()}>确认删除</button>
          <button type="button" className={btnGhost} onClick={() => setMode("none")}>取消</button>
        </div>
      )}
    </article>
  );
}

interface MachineDraft {
  name: string;
  status: "online" | "offline" | "maintenance";
  cpuPct: string;
  memPct: string;
  diskPct: string;
  memUsedGb: string;
  memTotalGb: string;
  diskUsedGb: string;
  diskTotalGb: string;
  uptimeHours: string;
  note: string;
}

function MachineForm({
  initial,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
}: {
  initial: MachineDraft;
  submitLabel: string;
  pending: boolean;
  onSubmit: (d: MachineDraft) => void;
  onCancel: () => void;
}) {
  const [d, setD] = useState(initial);
  const [error, setError] = useState("");
  const set = (k: keyof MachineDraft) => (e: { target: { value: string } }) =>
    setD((prev) => ({ ...prev, [k]: e.target.value }));
  const handle = (e: FormEvent) => {
    e.preventDefault();
    if (!d.name.trim()) {
      setError("请填写机器名称");
      return;
    }
    for (const [k, label] of [["cpuPct", "CPU"], ["memPct", "内存"], ["diskPct", "磁盘"]] as const) {
      const v = num(d[k], NaN);
      if (!Number.isFinite(v) || v < 0 || v > 100) {
        setError(`${label} 使用率请填 0–100 之间的数字`);
        return;
      }
    }
    onSubmit(d);
  };
  return (
    <form onSubmit={handle} className="grid grid-cols-2 gap-3">
      <div className="col-span-2 sm:col-span-1">
        <Field label="机器名称 *">
          <input {...FIELDS.addMachine.name} aria-label="机器名称" className={inputCls} value={d.name} onChange={set("name")} placeholder="如：专用机 01" />
        </Field>
      </div>
      <Field label="状态">
        <select
          aria-label="机器状态"
          className={inputCls}
          value={d.status}
          onChange={(e) => setD((p) => ({ ...p, status: e.target.value as MachineDraft["status"] }))}
        >
          <option value="online">在线</option>
          <option value="offline">离线</option>
          <option value="maintenance">维护中</option>
        </select>
      </Field>
      <Field label="CPU 使用率 % *">
        <input {...FIELDS.addMachine.cpuPct} aria-label="CPU 使用率百分比" step="any" className={`${inputCls} mono`} value={d.cpuPct} onChange={set("cpuPct")} inputMode="decimal" />
      </Field>
      <Field label="内存使用率 % *">
        <input {...FIELDS.addMachine.memPct} aria-label="内存使用率百分比" step="any" className={`${inputCls} mono`} value={d.memPct} onChange={set("memPct")} inputMode="decimal" />
      </Field>
      <Field label="磁盘使用率 % *">
        <input {...FIELDS.addMachine.diskPct} aria-label="磁盘使用率百分比" step="any" className={`${inputCls} mono`} value={d.diskPct} onChange={set("diskPct")} inputMode="decimal" />
      </Field>
      <Field label="已在线时长（小时）">
        <input {...FIELDS.addMachine.uptimeHours} aria-label="已在线时长小时" step="any" className={`${inputCls} mono`} value={d.uptimeHours} onChange={set("uptimeHours")} inputMode="decimal" />
      </Field>
      <Field label="内存已用 GB">
        <input {...FIELDS.addMachine.memUsedGb} aria-label="内存已用 GB" step="any" className={`${inputCls} mono`} value={d.memUsedGb} onChange={set("memUsedGb")} inputMode="decimal" placeholder="可选" />
      </Field>
      <Field label="内存总量 GB">
        <input {...FIELDS.addMachine.memTotalGb} aria-label="内存总量 GB" step="any" className={`${inputCls} mono`} value={d.memTotalGb} onChange={set("memTotalGb")} inputMode="decimal" placeholder="可选" />
      </Field>
      <Field label="磁盘已用 GB">
        <input {...FIELDS.addMachine.diskUsedGb} aria-label="磁盘已用 GB" step="any" className={`${inputCls} mono`} value={d.diskUsedGb} onChange={set("diskUsedGb")} inputMode="decimal" placeholder="可选" />
      </Field>
      <Field label="磁盘总量 GB">
        <input {...FIELDS.addMachine.diskTotalGb} aria-label="磁盘总量 GB" step="any" className={`${inputCls} mono`} value={d.diskTotalGb} onChange={set("diskTotalGb")} inputMode="decimal" placeholder="可选" />
      </Field>
      <div className="col-span-2">
        <Field label="备注">
          <input {...FIELDS.addMachine.note} aria-label="机器备注" className={inputCls} value={d.note} onChange={set("note")} placeholder="可选，不填账号与密钥" />
        </Field>
      </div>
      {error && <p role="alert" className="col-span-2 text-sm text-[var(--danger)]">{error}</p>}
      <div className="col-span-2 flex gap-2">
        <button type="submit" className={btnPrimary} disabled={pending}>{pending ? "保存中…" : submitLabel}</button>
        <button type="button" className={btnGhost} onClick={onCancel}>取消</button>
      </div>
    </form>
  );
}

function draftFromMachine(m: Machine): MachineDraft {
  return {
    name: m.name,
    status: m.status,
    cpuPct: String(m.cpuPct),
    memPct: String(m.memPct),
    diskPct: String(m.diskPct),
    memUsedGb: m.memUsedGb === null ? "" : String(m.memUsedGb),
    memTotalGb: m.memTotalGb === null ? "" : String(m.memTotalGb),
    diskUsedGb: m.diskUsedGb === null ? "" : String(m.diskUsedGb),
    diskTotalGb: m.diskTotalGb === null ? "" : String(m.diskTotalGb),
    uptimeHours: String(m.uptimeHours),
    note: m.note,
  };
}
function payloadFromMachineDraft(d: MachineDraft) {
  return {
    name: d.name.trim(),
    status: d.status,
    cpuPct: num(d.cpuPct),
    memPct: num(d.memPct),
    diskPct: num(d.diskPct),
    memUsedGb: numOrNull(d.memUsedGb),
    memTotalGb: numOrNull(d.memTotalGb),
    diskUsedGb: numOrNull(d.diskUsedGb),
    diskTotalGb: numOrNull(d.diskTotalGb),
    uptimeHours: num(d.uptimeHours),
    note: d.note.trim(),
  };
}

const STATUS_META: Record<Machine["status"], { label: string; color: string }> = {
  online: { label: "在线", color: "var(--ok)" },
  offline: { label: "离线", color: "var(--danger)" },
  maintenance: { label: "维护中", color: "var(--warn)" },
};

function MetricRow({ label, pct, detail }: { label: string; pct: number; detail?: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-sm text-[var(--dim)]">{label}</span>
        <span className="mono text-base font-semibold" style={{ color: levelColor(pct, 85) }}>
          {fmtPct(pct)}
          {detail && <span className="ml-2 text-xs font-normal text-[var(--dim)]">{detail}</span>}
        </span>
      </div>
      <Bar pct={pct} />
    </div>
  );
}

function MachineCard({ m, onError }: { m: Machine; onError: (msg: string) => void }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"none" | "edit" | "delete">("none");
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const fail = (e: unknown) => onError(e instanceof Error ? e.message : "操作失败，请重试");
  const update = useMutation({
    mutationFn: (d: MachineDraft) => api.updateMachine({ id: m.id, ...payloadFromMachineDraft(d) }),
    onSuccess: () => setMode("none"),
    onError: fail,
    onSettled: invalidate,
  });
  const del = useMutation({
    mutationFn: () => api.deleteMachine({ id: m.id }),
    onError: fail,
    onSettled: invalidate,
  });
  const meta = STATUS_META[m.status];
  const gb = (used: number | null, total: number | null) =>
    used !== null && total !== null ? `${used} / ${total} GB` : undefined;

  return (
    <article className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="truncate text-base font-semibold text-[var(--text)]">{m.name}</h3>
        <span className="flex shrink-0 items-center gap-1.5 text-sm font-medium" style={{ color: meta.color }}>
          <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: meta.color }} />
          {meta.label}
        </span>
      </div>
      <p className="mt-1 text-xs text-[var(--dim)]">
        已在线 <span className="mono text-[var(--text)]">{fmtUptime(m.uptimeHours)}</span> · 最近记录{" "}
        {new Date(m.updatedAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
      </p>

      <div className="mt-3 grid gap-3">
        <MetricRow label="CPU" pct={m.cpuPct} />
        <MetricRow label="内存" pct={m.memPct} detail={gb(m.memUsedGb, m.memTotalGb)} />
        <MetricRow label="磁盘" pct={m.diskPct} detail={gb(m.diskUsedGb, m.diskTotalGb)} />
      </div>

      {m.note && <p className="mt-2 text-xs text-[var(--dim)]">{m.note}</p>}

      {m.history.length > 1 && (
        <div className="mt-3">
          <Sparkline points={m.history.map((h) => h.cpuPct)} color="var(--accent)" label={`${m.name} CPU 历史曲线`} />
          <p className="text-[11px] text-[var(--dim)]">CPU 历史 {m.history.length} 次快照</p>
        </div>
      )}

      {mode === "none" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} onClick={() => setMode("edit")}>更新状态</button>
          <button type="button" className={btnGhost} aria-label={`删除 ${m.name}`} onClick={() => setMode("delete")}>删除</button>
        </div>
      )}
      {mode === "edit" && (
        <div className="mt-3 rounded-lg bg-[var(--surface2)] p-3">
          <MachineForm
            initial={draftFromMachine(m)}
            submitLabel="保存状态"
            pending={update.isPending}
            onSubmit={(d) => update.mutate(d)}
            onCancel={() => setMode("none")}
          />
        </div>
      )}
      {mode === "delete" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface2)] p-3">
          <span className="text-sm text-[var(--text)]">删除「{m.name}」及历史记录？</span>
          <button type="button" className={btnDanger} disabled={del.isPending} onClick={() => del.mutate()}>确认删除</button>
          <button type="button" className={btnGhost} onClick={() => setMode("none")}>取消</button>
        </div>
      )}
    </article>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState("");
  const [addingService, setAddingService] = useState(false);
  const [addingMachine, setAddingMachine] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const fail = (e: unknown) => setNotice(e instanceof Error ? e.message : "操作失败，请重试");

  const addService = useMutation({
    mutationFn: (d: ServiceDraft) => api.addService(payloadFromDraft(d)),
    onSuccess: () => { setAddingService(false); setNotice("服务已添加"); },
    onError: fail,
    onSettled: invalidate,
  });
  const addMachine = useMutation({
    mutationFn: (d: MachineDraft) => api.addMachine(payloadFromMachineDraft(d)),
    onSuccess: () => { setAddingMachine(false); setNotice("机器已添加"); },
    onError: fail,
    onSettled: invalidate,
  });
  const loadExample = useMutation({
    mutationFn: () => api.loadExample({}),
    onSuccess: () => setNotice("示例已载入，可随时一键清空"),
    onError: fail,
    onSettled: invalidate,
  });
  const clearAll = useMutation({
    mutationFn: () => api.clearAll({}),
    onSuccess: () => { setConfirmClear(false); setNotice("已清空全部数据"); },
    onError: fail,
    onSettled: invalidate,
  });

  const services = useMemo(() => state.data?.services ?? [], [state.data]);
  const machines = useMemo(() => state.data?.machines ?? [], [state.data]);
  const sorted = useMemo(() => [...services].sort((a, b) => b.usagePct - a.usagePct), [services]);
  const top = sorted[0];
  const warnCount = services.filter((s) => s.usagePct >= s.threshold).length;
  const onlineCount = machines.filter((m) => m.status === "online").length;
  const empty = services.length === 0 && machines.length === 0;

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-10">
        {/* 总览带 */}
        <section aria-label="总览" className="pt-5">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
              <p className="text-[11px] text-[var(--dim)]">最高使用率</p>
              <p
                className="mono mt-1 text-2xl font-bold leading-none sm:text-4xl"
                style={{ color: top ? levelColor(top.usagePct, top.threshold) : "var(--dim)" }}
              >
                {top ? fmtPct(top.usagePct) : "—"}
              </p>
              <p className="mt-1 truncate text-[11px] text-[var(--dim)]">{top ? top.name : "暂无服务"}</p>
            </div>
            <div
              className="rounded-[var(--radius)] border bg-[var(--surface)] p-3 sm:p-4"
              style={{ borderColor: warnCount > 0 ? "var(--danger)" : "var(--border)" }}
            >
              <p className="text-[11px] text-[var(--dim)]">阈值预警</p>
              <p
                className="mono mt-1 text-2xl font-bold leading-none sm:text-4xl"
                style={{ color: warnCount > 0 ? "var(--danger)" : "var(--ok)" }}
              >
                {warnCount}
              </p>
              <p className="mt-1 text-[11px] text-[var(--dim)]">个服务已达提醒线</p>
            </div>
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
              <p className="text-[11px] text-[var(--dim)]">专用机在线</p>
              <p className="mono mt-1 text-2xl font-bold leading-none text-[var(--text)] sm:text-4xl">
                {onlineCount}
                <span className="text-base text-[var(--dim)]"> / {machines.length}</span>
              </p>
              <p className="mt-1 text-[11px] text-[var(--dim)]">
                {machines.length === 0 ? "暂无机器" : onlineCount === machines.length ? "全部在线" : "有机器未在线"}
              </p>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-[var(--dim)]">手动录入 · 不连接任何账号 · 不保存密钥 · 数据保存在本空间</p>
        </section>

        {notice && (
          <p role="status" className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
            {notice}
          </p>
        )}

        {state.isPending && <p className="py-10 text-center text-sm text-[var(--dim)]">正在读取监控数据…</p>}
        {state.error && (
          <div className="py-10 text-center">
            <p className="text-sm text-[var(--danger)]">读取失败，请重试</p>
            <button type="button" className={`${btnGhost} mt-3`} onClick={() => state.refetch()}>重新读取</button>
          </div>
        )}

        {state.data && empty && !addingService && !addingMachine && (
          <section className="mt-6 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 text-center">
            <p className="text-4xl" aria-hidden>📟</p>
            <h2 className="mt-2 text-lg font-semibold text-[var(--text)]">还没有监控对象</h2>
            <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">
              添加你常用的 AI 服务，填上本周使用率与重置时间；再登记专用机的 CPU、内存、磁盘与在线时长，之后每次更新读数即可。
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button type="button" className={btnPrimary} onClick={() => setAddingService(true)}>添加 AI 服务</button>
              <button type="button" className={btnGhost} onClick={() => setAddingMachine(true)}>添加专用机</button>
              <button type="button" className={btnGhost} disabled={loadExample.isPending} onClick={() => loadExample.mutate()}>
                {loadExample.isPending ? "载入中…" : "载入示例看看"}
              </button>
            </div>
          </section>
        )}

        {state.data && (
          <>
            <section aria-label="AI 服务额度" className="mt-7">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-[var(--text)]">
                  AI 服务额度 <span className="mono text-sm font-normal text-[var(--dim)]">{services.length}</span>
                </h2>
                {!addingService && (
                  <button type="button" className={btnPrimary} onClick={() => setAddingService(true)}>＋ 添加服务</button>
                )}
              </div>

              {addingService && (
                <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                  <ServiceForm
                    initial={{ name: "", plan: "", usagePct: "", resetAt: "", threshold: "85", note: "" }}
                    submitLabel="添加服务"
                    pending={addService.isPending}
                    onSubmit={(d) => addService.mutate(d)}
                    onCancel={() => setAddingService(false)}
                  />
                </div>
              )}

              {warnCount > 0 && (
                <p role="alert" className="mt-3 rounded-lg border border-[var(--danger)] px-3 py-2 text-sm text-[var(--danger)]">
                  ⚠ {services.filter((s) => s.usagePct >= s.threshold).map((s) => s.name).join("、")} 已达到提醒阈值，注意额度余量或等重置。
                </p>
              )}

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {sorted.map((s) => (
                  <ServiceCard key={s.id} s={s} now={now} onError={setNotice} />
                ))}
              </div>
              {services.length === 0 && !addingService && (
                <p className="mt-3 text-sm text-[var(--dim)]">暂无服务，点「添加服务」开始记录。</p>
              )}
            </section>

            <section aria-label="专用机状态" className="mt-8">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-[var(--text)]">
                  专用机状态 <span className="mono text-sm font-normal text-[var(--dim)]">{machines.length}</span>
                </h2>
                {!addingMachine && (
                  <button type="button" className={btnPrimary} onClick={() => setAddingMachine(true)}>＋ 添加机器</button>
                )}
              </div>

              {addingMachine && (
                <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                  <MachineForm
                    initial={{
                      name: "", status: "online", cpuPct: "", memPct: "", diskPct: "",
                      memUsedGb: "", memTotalGb: "", diskUsedGb: "", diskTotalGb: "",
                      uptimeHours: "", note: "",
                    }}
                    submitLabel="添加机器"
                    pending={addMachine.isPending}
                    onSubmit={(d) => addMachine.mutate(d)}
                    onCancel={() => setAddingMachine(false)}
                  />
                </div>
              )}

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {machines.map((m) => (
                  <MachineCard key={m.id} m={m} onError={setNotice} />
                ))}
              </div>
              {machines.length === 0 && !addingMachine && (
                <p className="mt-3 text-sm text-[var(--dim)]">暂无机器，点「添加机器」登记专用机状态。</p>
              )}
            </section>

            {!empty && (
              <section aria-label="数据管理" className="mt-10 border-t border-[var(--border)] pt-4">
                {!confirmClear ? (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btnGhost} disabled={loadExample.isPending} onClick={() => loadExample.mutate()}>
                      载入示例
                    </button>
                    <button type="button" className={btnDanger} onClick={() => setConfirmClear(true)}>清空全部数据</button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-[var(--text)]">确定清空全部服务、机器与历史记录？此操作不可恢复。</span>
                    <button type="button" className={btnDanger} disabled={clearAll.isPending} onClick={() => clearAll.mutate()}>
                      {clearAll.isPending ? "清空中…" : "确认清空"}
                    </button>
                    <button type="button" className={btnGhost} onClick={() => setConfirmClear(false)}>取消</button>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
