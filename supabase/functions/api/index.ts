import postgres from "postgres";
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { summarizeDay, totals, type Period } from "./calc.ts";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3, idle_timeout: 20 });
const TZ = "Africa/Cairo", SLOT = 20, SLOT_LIFE = 45;
class Bad extends Error { constructor(m: string, public code = 400) { super(m); } }
const bad = (m: string, code = 400): never => { throw new Bad(m, code); };

// ---------- أدوات ----------
const enc = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const sha = async (s: string) => b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
const str = (v: unknown, max: number, name: string) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s.length > max) bad(`راجع خانة ${name}`);
  return s;
};
const id = (v: unknown) => { const n = Number(v); if (!Number.isSafeInteger(n) || n < 1) bad("رقم غير صحيح"); return n; };
const day = (v: unknown) => {
  const s = String(v ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(+new Date(s + "T00:00Z")) || new Date(s + "T00:00Z").toISOString().slice(0, 10) !== s) bad("التاريخ غير صحيح");
  return s;
};
const time = (v: unknown) => { const s = String(v ?? "").slice(0, 5); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) bad("الوقت غير صحيح"); return s; };
const int = (v: unknown, lo: number, hi: number, name: string) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) bad(`راجع خانة ${name}`); return n; };
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const weekday = (d: string) => new Date(d + "T00:00Z").getUTCDay();

let cfg: Record<string, string> = {}, cfgAt = 0;
async function config() {
  if (Date.now() - cfgAt > 60_000) {
    cfg = Object.fromEntries((await sql`select key, value from private.config`).map((r) => [r.key, r.value]));
    cfgAt = Date.now();
  }
  return cfg;
}
const origins = (c: Record<string, string>) => (c.origins ?? "").split(",").map((s) => s.trim()).filter(Boolean);

async function mac(text: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode((await config()).qr_secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(text))).slice(0, 16));
}
const qrToken = async (kiosk: number, slot: number) => `${kiosk}.${slot}.${await mac(`${kiosk}.${slot}`)}`;
async function checkQr(v: unknown) {
  const [k, s, m] = String(v ?? "").split(".");
  if (!/^\d{1,9}$/.test(k ?? "") || !/^\d{1,12}$/.test(s ?? "") || m !== (await mac(`${k}.${s}`))) bad("الكود ده مش سليم. صوّر الكود اللي على الشاشة تاني.");
  const age = Date.now() / 1000 - Number(s) * SLOT;
  if (age < -SLOT || age > SLOT_LIFE) bad("الكود ده قديم. صوّر الكود اللي على الشاشة دلوقتي.");
  const [row] = await sql`select id from private.kiosks where id = ${k} and active`;
  if (!row) bad("شاشة المكان دي متوقفة.");
  return Number(k);
}

async function newChallenge(c: { purpose: string; challenge?: string; employee?: number | null; code?: string | null; kiosk?: number | null; seconds?: number }) {
  await sql`delete from private.challenges where expires_at < now()`;
  const [r] = await sql`insert into private.challenges (purpose, challenge, employee_id, code_hash, kiosk_id, expires_at)
    values (${c.purpose}, ${c.challenge ?? ""}, ${c.employee ?? null}, ${c.code ?? null}, ${c.kiosk ?? null}, now() + make_interval(secs => ${c.seconds ?? 120})) returning id`;
  return r.id as string;
}
async function useChallenge(v: unknown, purpose: string) {
  if (!/^[0-9a-f-]{36}$/.test(String(v))) bad("ابدأ من الأول.");
  const [r] = await sql`delete from private.challenges where id = ${String(v)} and purpose = ${purpose} and expires_at > now() returning *`;
  return r ?? bad("الوقت خلص. ابدأ من الأول.");
}

type Emp = { id: number; name: string; role: string; can_remote: boolean; tracked: boolean; shift_id: number | null };
async function session(token: unknown): Promise<Emp> {
  const [e] = typeof token === "string" && token
    ? await sql`select e.id::int, e.name, e.role, e.can_remote, e.tracked, e.shift_id::int from private.sessions s join public.employees e on e.id = s.employee_id
        where s.token_hash = ${await sha(token)} and s.expires_at > now() and e.active`
    : [];
  return (e as Emp) ?? bad("سجل دخولك ببصمتك.", 401);
}
async function manager(token: unknown) { const e = await session(token); if (e.role !== "manager") bad("الصفحة دي للمدير بس.", 403); return e; }
async function newSession(employee: number) {
  const token = random();
  await sql`delete from private.sessions where expires_at < now()`;
  await sql`insert into private.sessions values (${await sha(token)}, ${employee}, now() + interval '90 days')`;
  return token;
}
async function newInvite(target: { employee?: number; kiosk?: number }) {
  const code = random(12);
  await sql`delete from private.invites where (employee_id = ${target.employee ?? null} or kiosk_id = ${target.kiosk ?? null}) and used_at is null`;
  await sql`insert into private.invites (code_hash, employee_id, kiosk_id, expires_at) values (${await sha(code)}, ${target.employee ?? null}, ${target.kiosk ?? null}, now() + interval '7 days')`;
  return code;
}

// ---------- البصمة ----------
async function authOptions(purpose: string, extra: { kiosk?: number | null } = {}) {
  const o = await generateAuthenticationOptions({ rpID: (await config()).rp_id, userVerification: "required" });
  return { id: await newChallenge({ purpose, challenge: o.challenge, ...extra }), options: o };
}
// deno-lint-ignore no-explicit-any
async function verifyPasskey(response: any, challenge: string): Promise<Emp> {
  const c = await config();
  const [k] = await sql`select p.*, p.employee_id::int as emp from private.passkeys p join public.employees e on e.id = p.employee_id and e.active where p.id = ${String(response?.id ?? "")}`;
  if (!k) bad("البصمة دي مش متسجلة عندنا. اطلب من المدير لينك تسجيل.");
  let v;
  try {
    v = await verifyAuthenticationResponse({ response, expectedChallenge: challenge, expectedOrigin: origins(c), expectedRPID: c.rp_id, requireUserVerification: true,
      credential: { id: k.id, publicKey: new Uint8Array(k.public_key), counter: Number(k.counter), transports: k.transports } });
  } catch (e) { console.error("auth", e instanceof Error ? e.message : e); }
  if (!v?.verified) bad("البصمة ما اتأكدتش. جرب تاني.");
  await sql`update private.passkeys set counter = ${v!.authenticationInfo.newCounter}, last_used_at = now() where id = ${k.id}`;
  const [e] = await sql`select id::int, name, role, can_remote, tracked, shift_id::int from public.employees where id = ${k.emp}`;
  return e as Emp;
}

// ---------- الحضور ----------
const ACTIONS = ["in", "end", "break", "errand"];
// deno-lint-ignore no-explicit-any
type Q = any;
async function state(q: Q, employee: number) {
  // الفترة المفتوحة بتفضل مفتوحة 16 ساعة، عشان اللي يعدي نص الليل يقدر يسجل انصراف
  const [r] = await q`select id::int, check_out, out_kind from public.attendance where employee_id = ${employee}
    and (work_date = (now() at time zone ${TZ})::date or (check_out is null and check_in > now() - interval '16 hours')) order by coalesce(check_in, check_out) desc limit 1`;
  return { open: r && !r.check_out ? (r.id as number) : null, state: (!r ? "none" : r.check_out ? r.out_kind : "in") as string };
}
async function punch(e: Emp, action: unknown, kiosk: number | null) {
  if (!ACTIONS.includes(String(action))) bad("اختار حضور ولا انصراف.");
  if (kiosk == null && !e.can_remote) bad("لازم تصوّر الكود اللي في المكان.");
  return await sql.begin(async (q: Q) => {
    await q`select 1 from public.employees where id = ${e.id} for update`;
    const s = await state(q, e.id), remote = kiosk == null;
    if (action === "in") {
      if (s.open) bad("إنت مسجل حضور بالفعل.");
      await q`insert into public.attendance (employee_id, work_date, check_in, in_remote, shift_id) values (${e.id}, (now() at time zone ${TZ})::date, now(), ${remote}, ${e.shift_id})`;
    } else {
      if (!s.open) bad("إنت مش مسجل حضور دلوقتي.");
      await q`update public.attendance set check_out = greatest(now(), check_in + interval '1 second'), out_kind = ${String(action)}, out_remote = ${remote}, updated_at = now() where id = ${s.open}`;
    }
    return action as string;
  });
}

type Day = { date: string } & ReturnType<typeof summarizeDay> & { periods: Period[] };
async function days(from: string, to: string, employee: number | null) {
  const [clock] = await sql`select (now() at time zone ${TZ})::date::text as today, floor(extract(epoch from (now() at time zone ${TZ})::time) / 60)::int as now`;
  const mins = (c: string) => sql`floor(extract(epoch from (${sql(c)} at time zone ${TZ}) - a.work_date::timestamp) / 60)::int`;
  const rows = await sql`select a.employee_id::int as e, a.work_date::text as d, a.shift_id::int as s, ${mins("check_in")} as i, ${mins("check_out")} as o, a.out_kind as k, a.in_remote as ir, a.out_remote as "or", a.edited as ed
    from public.attendance a where a.work_date between ${from} and ${to} and (${employee}::bigint is null or a.employee_id = ${employee}) order by coalesce(a.check_in, a.check_out)`;
  const shifts = new Map((await sql`select id::int, floor(extract(epoch from start_time) / 60)::int as start, floor(extract(epoch from end_time) / 60)::int as "end", grace_minutes as grace, break_minutes as brk, work_days from public.shifts`).map((s) => [s.id, s]));
  const off = await sql`select employee_id::int as e, day::text as d, kind from public.days_off where day between ${from} and ${to}`;
  const staff = await sql`select id::int, name, shift_id::int as s, started_on::text as started, active, tracked from public.employees
    where (${employee}::bigint is null or id = ${employee}) and (active or exists (select 1 from public.attendance a where a.employee_id = employees.id and a.work_date between ${from} and ${to})) order by id`;
  const byDay = Map.groupBy(rows, (r) => r.e + "|" + r.d);
  const offs = new Map(off.map((o) => [(o.e ?? "all") + "|" + o.d, o.kind]));
  const last = to < clock.today ? to : clock.today;
  return { today: clock.today as string, now: clock.now as number, staff: staff.map((e) => {
    const list: Day[] = [];
    for (let d = from; d <= last; d = addDays(d, 1)) {
      const p = byDay.get(e.id + "|" + d) ?? [], shift = shifts.get(p[0]?.s ?? e.s) ?? null, isToday = d === clock.today;
      const periods = p.map(({ i, o, k, ir, or, ed }) => ({ i, o, k, ir, or, ed })) as Period[];
      list.push({ date: d, periods, ...summarizeDay({ periods, shift: shift as never, workday: !!shift?.work_days.includes(weekday(d)), off: offs.get(e.id + "|" + d) ?? offs.get("all|" + d) ?? null,
        isToday, now: clock.now, counted: e.tracked && e.active && !!e.started && (d > e.started || (isToday && d === e.started)) }) });
    }
    return { id: e.id as number, name: e.name as string, tracked: e.tracked as boolean, days: list };
  }) };
}
const monthRange = (v: unknown) => {
  const m = String(v ?? ""); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) bad("الشهر غير صحيح");
  const [y, n] = m.split("-").map(Number);
  return [m + "-01", new Date(Date.UTC(y, n, 0)).toISOString().slice(0, 10)] as const;
};

async function applyRequest(q: Q, r: Q, by: number) {
  const rows = await q`select id::int, check_in, check_out from public.attendance where employee_id = ${r.employee_id} and work_date = ${r.d}::date order by coalesce(check_in, check_out) for update`;
  const isIn = r.kind === "check_in", row = isIn ? rows[0] : rows[rows.length - 1];
  const old = row ? (isIn ? row.check_in : row.check_out) : null;
  try {
    if (!row) {
      await q`insert into public.attendance (employee_id, work_date, check_in, check_out, out_kind, edited, shift_id)
        select id, ${r.d}::date, ${isIn ? r.requested_time : null}, ${isIn ? null : r.requested_time}, ${isIn ? null : "end"}, true, shift_id from public.employees where id = ${r.employee_id}`;
    } else if (isIn) await q`update public.attendance set check_in = ${r.requested_time}, edited = true, updated_at = now() where id = ${row.id}`;
    else await q`update public.attendance set check_out = ${r.requested_time}, out_kind = 'end', edited = true, updated_at = now() where id = ${row.id}`;
  } catch (e) { if ((e as { code?: string }).code === "23514") bad("الوقت ده مش راكب مع باقي اليوم: الانصراف لازم يبقى بعد الحضور."); throw e; }
  await q`update public.correction_requests set status = 'approved', old_time = ${old}, decided_by = ${by}, decided_at = now() where id = ${r.id}`;
}
async function createRequest(q: Q, employee: number, b: Record<string, unknown>) {
  const d = day(b.day), t = time(b.time), kind = b.kind === "check_in" || b.kind === "check_out" ? b.kind : bad("اختار حضور ولا انصراف."), why = str(b.reason, 300, "السبب");
  const [ok] = await q`select (${d}::date + ${t}::time) at time zone ${TZ} as at, (${d}::date + ${t}::time) at time zone ${TZ} <= now() as past, ${d}::date >= (now() at time zone ${TZ})::date - 62 as recent`;
  if (!ok.past) bad("الوقت ده لسه ما جاش.");
  if (!ok.recent) bad("اليوم ده قديم أوي.");
  try {
    const [r] = await q`insert into public.correction_requests (employee_id, work_date, kind, requested_time, reason) values (${employee}, ${d}, ${kind}, ${ok.at}, ${why}) returning *, work_date::text as d`;
    return r;
  } catch (e) { if ((e as { code?: string }).code === "23505") bad("فيه طلب لنفس اليوم مستني الموافقة."); throw e; }
}
const requests = (employee: number | null) => sql`select r.id::int, r.employee_id::int as employee, e.name, r.work_date::text as day, r.kind, to_char(r.requested_time at time zone ${TZ}, 'HH24:MI') as time,
  to_char(r.old_time at time zone ${TZ}, 'HH24:MI') as old, r.reason, r.status from public.correction_requests r join public.employees e on e.id = r.employee_id
  where ${employee}::bigint is null or r.employee_id = ${employee} order by (r.status = 'pending') desc, r.id desc limit 60`;

// ---------- العمليات ----------
// deno-lint-ignore no-explicit-any
const ops: Record<string, (b: any) => Promise<unknown>> = {
  async "join.start"(b) {
    const hash = await sha(str(b.code, 64, "الكود"));
    const [i] = await sql`select i.employee_id::int as id, e.name from private.invites i join public.employees e on e.id = i.employee_id and e.active where code_hash = ${hash} and used_at is null and expires_at > now()`;
    if (!i) bad("اللينك ده خلص أو اتستخدم قبل كده. اطلب من المدير لينك جديد.");
    const c = await config();
    const o = await generateRegistrationOptions({ rpName: c.rp_name ?? "البصمة", rpID: c.rp_id, userName: i.name, userDisplayName: i.name, userID: enc.encode("emp-" + i.id),
      attestationType: "none", authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", userVerification: "required" } });
    return { name: i.name, id: await newChallenge({ purpose: "join", challenge: o.challenge, employee: i.id, code: hash, seconds: 600 }), options: o };
  },
  async "join.finish"(b) {
    const ch = await useChallenge(b.id, "join"), c = await config();
    let v;
    try { v = await verifyRegistrationResponse({ response: b.response, expectedChallenge: ch.challenge, expectedOrigin: origins(c), expectedRPID: c.rp_id, requireUserVerification: true }); }
    catch (e) { console.error("join", e instanceof Error ? e.message : e); }
    if (!v?.verified || !v.registrationInfo) bad("التسجيل ما كملش. افتح اللينك وجرب تاني.");
    const k = v!.registrationInfo!.credential, device = typeof b.device === "string" ? b.device.slice(0, 64) : null;
    await sql.begin(async (q: Q) => {
      const used = await q`update private.invites set used_at = now() where code_hash = ${ch.code_hash} and used_at is null and expires_at > now() returning 1`;
      if (!used.length) bad("اللينك ده اتستخدم قبل كده.");
      const [e] = await q`update public.employees set started_on = coalesce(started_on, (now() at time zone ${TZ})::date) where id = ${ch.employee_id} and active returning role`;
      if (!e) bad("الحساب ده متوقف.");
      // الموظف له موبايل واحد: تسجيل موبايل جديد بيلغي القديم
      if (e.role !== "manager") { await q`delete from private.passkeys where employee_id = ${ch.employee_id}`; await q`delete from private.sessions where employee_id = ${ch.employee_id}`; }
      await q`insert into private.passkeys (id, employee_id, public_key, counter, transports, device_id) values (${k.id}, ${ch.employee_id}, ${k.publicKey as never}, ${k.counter}, ${k.transports ?? []}, ${device})`;
    });
    return { token: await newSession(ch.employee_id) };
  },
  "login.start": () => authOptions("login"),
  async "login.finish"(b) { const ch = await useChallenge(b.id, "login"); return { token: await newSession((await verifyPasskey(b.response, ch.challenge)).id) }; },
  async logout(b) { if (typeof b.token === "string") await sql`delete from private.sessions where token_hash = ${await sha(b.token)}`; return {}; },

  // الكود بيتأكد أول ما الصفحة تفتح، وبعدها معاه دقيقتين يحط بصمته
  "punch.start": async (b) => authOptions("punch", { kiosk: b.qr ? await checkQr(b.qr) : null }),
  async "punch.finish"(b) {
    const ch = await useChallenge(b.id, "punch"), e = await verifyPasskey(b.response, ch.challenge), kiosk = ch.kiosk_id == null ? null : Number(ch.kiosk_id);
    if (kiosk == null && !e.can_remote) bad("لازم تصوّر الكود اللي في المكان.");
    if (b.action) return { done: await punch(e, b.action, kiosk), token: await newSession(e.id) };
    return { ticket: await newChallenge({ purpose: "ticket", employee: e.id, kiosk }), name: e.name, state: (await state(sql, e.id)).state, token: await newSession(e.id) };
  },
  async "punch.ticket"(b) {
    const ch = await useChallenge(b.ticket, "ticket");
    const [e] = await sql`select id::int, name, role, can_remote, tracked, shift_id::int from public.employees where id = ${ch.employee_id} and active`;
    if (!e) bad("الحساب ده متوقف.");
    return { done: await punch(e as Emp, b.action, ch.kiosk_id == null ? null : Number(ch.kiosk_id)) };
  },

  async me(b) {
    const e = await session(b.token), today = (await sql`select (now() at time zone ${TZ})::date::text as d`)[0].d as string;
    const r = await days(today.slice(0, 7) + "-01", today, e.id), mine = r.staff[0].days;
    const [shift] = await sql`select to_char(start_time, 'HH24:MI') as start, to_char(end_time, 'HH24:MI') as "end", grace_minutes as grace, break_minutes as brk from public.shifts where id = ${e.shift_id}`;
    const pending = e.role === "manager" ? (await sql`select count(*)::int as n from public.correction_requests where status = 'pending'`)[0].n : 0;
    return { name: e.name, role: e.role, tracked: e.tracked, remote: e.can_remote, shift, state: (await state(sql, e.id)).state, today: r.today, now: r.now, days: mine, totals: totals(mine), requests: await requests(e.id), pending };
  },
  async "request.create"(b) { const e = await session(b.token); await createRequest(sql, e.id, b); return {}; },

  // ---------- المدير ----------
  async "m.days"(b) {
    await manager(b.token);
    const from = day(b.from), to = day(b.to), n = (+new Date(to) - +new Date(from)) / 864e5;
    if (n < 0 || n > 62) bad("اختار فترة لحد شهرين.");
    const r = await days(from, to, b.employee ? id(b.employee) : null);
    return { ...r, staff: r.staff.filter((e) => e.tracked || e.days.some((d) => d.periods.length)) };
  },
  async "m.month"(b) {
    await manager(b.token);
    const [from, to] = monthRange(b.month), r = await days(from, to, null);
    return { today: r.today, staff: r.staff.filter((e) => e.tracked || e.days.some((d) => d.periods.length)).map((e) => ({ id: e.id, name: e.name, ...totals(e.days) })) };
  },
  async "m.requests"(b) { await manager(b.token); return { list: await requests(null) }; },
  async "m.decide"(b) {
    const m = await manager(b.token), rid = id(b.id);
    await sql.begin(async (q: Q) => {
      const [r] = await q`select *, work_date::text as d from public.correction_requests where id = ${rid} and status = 'pending' for update`;
      if (!r) bad("الطلب ده اتقرر فيه قبل كده.");
      if (b.approve === true) await applyRequest(q, r, m.id);
      else await q`update public.correction_requests set status = 'rejected', decided_by = ${m.id}, decided_at = now() where id = ${rid}`;
    });
    return {};
  },
  async "m.fix"(b) { const m = await manager(b.token), e = id(b.employee); await sql.begin(async (q: Q) => applyRequest(q, await createRequest(q, e, b), m.id)); return {}; },
  async "m.setup"(b) {
    await manager(b.token);
    return {
      staff: await sql`select e.id::int, e.name, e.role, e.shift_id::int as shift, e.can_remote as remote, e.tracked, e.active, count(p.id)::int as phones,
        (select string_agg(distinct o.name, '، ') from private.passkeys a join private.passkeys c on c.device_id = a.device_id and c.employee_id <> a.employee_id join public.employees o on o.id = c.employee_id where a.employee_id = e.id) as shared
        from public.employees e left join private.passkeys p on p.employee_id = e.id group by e.id order by e.active desc, e.id`,
      shifts: await sql`select id::int, name, to_char(start_time, 'HH24:MI') as start, to_char(end_time, 'HH24:MI') as "end", grace_minutes as grace, break_minutes as brk, work_days as days from public.shifts where active order by id`,
      off: await sql`select d.id::int, d.day::text, d.kind, d.note, e.name from public.days_off d left join public.employees e on e.id = d.employee_id where d.day >= (now() at time zone ${TZ})::date - 31 order by d.day desc limit 200`,
      kiosks: await sql`select id::int, name, token_hash is not null as paired, last_seen > now() - interval '3 minutes' as live from private.kiosks where active order by id`,
    };
  },
  async "m.staff"(b) {
    const m = await manager(b.token), v = { name: str(b.name, 60, "الاسم"), role: b.role === "manager" ? "manager" : "employee", shift_id: b.shift ? id(b.shift) : null, can_remote: b.remote === true, tracked: b.tracked === true, active: b.active !== false };
    if (v.tracked && !v.shift_id) bad("اختار الشيفت.");
    if (!b.id) { await sql`insert into public.employees ${sql(v)}`; return {}; }
    if (id(b.id) === m.id && (v.role !== "manager" || !v.active)) bad("مينفعش توقف نفسك أو تشيل صلاحيتك.");
    await sql`update public.employees set ${sql(v)} where id = ${b.id}`;
    if (!v.active) { await sql`delete from private.sessions where employee_id = ${b.id}`; await sql`delete from private.passkeys where employee_id = ${b.id}`; await sql`delete from private.invites where employee_id = ${b.id}`; }
    return {};
  },
  async "m.invite"(b) {
    await manager(b.token);
    const [e] = await sql`select id::int from public.employees where id = ${id(b.id)} and active`;
    if (!e) bad("الموظف ده متوقف.");
    return { code: await newInvite({ employee: e.id }) };
  },
  async "m.shift"(b) {
    await manager(b.token);
    const v = { name: str(b.name, 40, "اسم الشيفت"), start_time: time(b.start), end_time: time(b.end), grace_minutes: int(b.grace, 0, 240, "السماح"), break_minutes: int(b.brk, 0, 240, "الخروج الشخصي") };
    const wd = [...new Set<number>((Array.isArray(b.days) ? b.days : []).map(Number))].filter((n) => Number.isInteger(n) && n >= 0 && n <= 6).sort();
    if (!wd.length) bad("اختار أيام الشغل.");
    if (v.end_time <= v.start_time) bad("ميعاد الانصراف لازم يبقى بعد الحضور.");
    await sql.begin(async (q: Q) => {
      const [n] = await q`insert into public.shifts (name, start_time, end_time, grace_minutes, break_minutes, work_days) values (${v.name}, ${v.start_time}, ${v.end_time}, ${v.grace_minutes}, ${v.break_minutes}, ${wd}::smallint[]) returning id`;
      if (b.id) { await q`update public.shifts set active = false where id = ${id(b.id)}`; await q`update public.employees set shift_id = ${n.id} where shift_id = ${b.id}`; }
    });
    return {};
  },
  async "m.off.add"(b) {
    await manager(b.token);
    const from = day(b.from), to = day(b.to || b.from), n = (+new Date(to) - +new Date(from)) / 864e5, e = b.employee ? id(b.employee) : null;
    if (n < 0 || n > 60) bad("راجع تاريخ الإجازة.");
    await sql`insert into public.days_off (employee_id, day, kind, note) select ${e}::bigint, g::date, ${e ? "leave" : "holiday"}, ${String(b.note ?? "").slice(0, 200)} from generate_series(${from}::date, ${to}::date, interval '1 day') g on conflict do nothing`;
    return {};
  },
  async "m.off.del"(b) { await manager(b.token); await sql`delete from public.days_off where id = ${id(b.id)}`; return {}; },
  async "m.kiosk"(b) {
    await manager(b.token);
    const k = b.id ? id(b.id) : (await sql`insert into private.kiosks (name) values (${str(b.name, 40, "اسم المكان")}) returning id::int`)[0].id;
    return { code: await newInvite({ kiosk: k }) };
  },
  async "m.kiosk.off"(b) { await manager(b.token); await sql`update private.kiosks set active = false, token_hash = null where id = ${id(b.id)}`; return {}; },

  // ---------- شاشة المكان ----------
  async "kiosk.pair"(b) {
    const token = random(), hash = await sha(str(b.code, 64, "الكود"));
    return await sql.begin(async (q: Q) => {
      const [i] = await q`update private.invites set used_at = now() where code_hash = ${hash} and kiosk_id is not null and used_at is null and expires_at > now() returning kiosk_id`;
      if (!i) bad("لينك الشاشة ده خلص أو اتستخدم. اعمل لينك جديد من شاشة المدير.");
      const h = await sha(token);
      await q`update private.kiosks set token_hash = ${h} where id = ${i.kiosk_id} and active`;
      return { token };
    });
  },
  async "kiosk.tick"(b) {
    const [k] = typeof b.kiosk === "string" ? await sql`update private.kiosks set last_seen = now() where token_hash = ${await sha(b.kiosk)} and active returning id::int, name` : [];
    if (!k) bad("الشاشة دي مش متفعلة.", 401);
    const s = Math.floor(Date.now() / 1000 / SLOT);
    const recent = await sql`select e.name, x.kind, to_char(x.at at time zone ${TZ}, 'HH24:MI') as time from public.attendance a join public.employees e on e.id = a.employee_id
      cross join lateral (values ('in', a.check_in, a.in_remote), (a.out_kind, a.check_out, a.out_remote)) x(kind, at, remote)
      where a.work_date = (now() at time zone ${TZ})::date and x.at is not null and not x.remote and not a.edited order by x.at desc limit 5`;
    return { name: k.name, server: Date.now(), slot: SLOT, first: s, codes: await Promise.all(Array.from({ length: 30 }, (_, n) => qrToken(k.id, s + n))), recent };
  },
};

const handler = async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  const h: Record<string, string> = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", vary: "origin" };
  try {
    if (origins(await config()).includes(origin)) Object.assign(h, { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type", "access-control-max-age": "86400" });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    if (req.method !== "POST") return new Response('{"ok":true}', { headers: h });
    const text = await req.text();
    if (text.length > 20_000) bad("الطلب كبير أوي.", 413);
    let b; try { b = JSON.parse(text); } catch { bad("طلب غير مفهوم."); }
    const op = b && typeof b === "object" && Object.hasOwn(ops, b.op) ? ops[b.op] : bad("طلب غير معروف.", 404);
    return new Response(JSON.stringify(await op(b)), { headers: h });
  } catch (e) {
    if (e instanceof Bad) return new Response(JSON.stringify({ error: e.message }), { status: e.code, headers: h });
    console.error(e);
    return new Response(JSON.stringify({ error: "حصلت مشكلة عندنا. جرب تاني كمان شوية." }), { status: 500, headers: h });
  }
};
const port = Deno.env.get("PORT");
port ? Deno.serve({ port: Number(port) }, handler) : Deno.serve(handler);
