// حساب اليوم. كل الأوقات دقايق من نص الليل بتوقيت القاهرة.
export type Period = { i: number | null; o: number | null; k: "end" | "break" | "errand" | null; ir?: boolean; or?: boolean; ed?: boolean };
export type Shift = { start: number; end: number; grace: number; brk: number };
export type DayInput = { periods: Period[]; shift: Shift | null; workday: boolean; off: "leave" | "unpaid" | "holiday" | null; isToday: boolean; now: number; counted: boolean };
export const EARLY_TOLERANCE = 5; // خروج قبل الميعاد بـ 5 دقايق أو أقل ما بيتحسبش
export const EXTRA_MIN = 30; // الوقت الزيادة بيظهر من نص ساعة

export function summarizeDay(x: DayInput) {
  const p = [...x.periods].sort((a, b) => (a.i ?? a.o ?? 0) - (b.i ?? b.o ?? 0));
  const r = { status: "", in: null as number | null, out: null as number | null, late: 0, personal: 0, over: 0, early: 0, worked: 0, extra: 0, deduct: 0, missing: false,
    remote: p.some((q) => q.ir || q.or), edited: p.some((q) => q.ed) };
  if (!p.length) {
    if (x.off) r.status = x.off;
    else if (!x.workday || !x.shift) r.status = "off";
    else if (!x.counted) r.status = "none";
    else if (x.isToday && x.now < x.shift.end) r.status = "notyet";
    else r.status = "absent";
    return r;
  }
  const s = x.shift, last = p[p.length - 1], due = !!s && x.workday && !x.off;
  r.in = p[0].i;
  r.out = last.o;
  r.missing = p.some((q) => q.i == null) || (last.o == null && !x.isToday);
  p.forEach((q, n) => {
    const o = q.o ?? (x.isToday && n === p.length - 1 ? x.now : null);
    if (q.i != null && o != null) r.worked += Math.max(0, o - q.i);
    const next = p[n + 1];
    if (q.o == null) return;
    if (next?.i != null) {
      if (q.k === "errand") r.worked += next.i - q.o;
      else if (due) r.personal += Math.max(0, Math.min(next.i, s!.end) - Math.max(q.o, s!.start));
    } else if (!next && q.k === "errand" && s) r.worked += Math.max(0, (x.isToday ? Math.min(x.now, s.end) : s.end) - q.o);
  });
  if (due) {
    if (r.in != null && r.in - s!.start > s!.grace) r.late = Math.min(r.in, s!.end) - s!.start;
    r.over = Math.max(0, r.personal - s!.brk);
    // خروج شخصي لسه مفتوح النهارده ما يتحسبش انصراف بدري غير لما اليوم يخلص
    const left = last.k === "end" || (last.k === "break" && !(x.isToday && x.now < s!.end));
    if (left && last.o != null && s!.end - last.o > EARLY_TOLERANCE) r.early = s!.end - Math.max(last.o, s!.start);
    r.deduct = Math.min(s!.end - s!.start, r.late + r.over + r.early);
    if (last.o != null && last.k === "end" && last.o - s!.end >= EXTRA_MIN) r.extra = last.o - s!.end;
  } else r.extra = r.worked;
  r.status = r.late ? "late" : "present";
  return r;
}

export function totals(days: ReturnType<typeof summarizeDay>[]) {
  const t = { present: 0, absent: 0, leave: 0, unpaid: 0, lateDays: 0, late: 0, over: 0, early: 0, deduct: 0, extra: 0, worked: 0, missing: 0 };
  for (const d of days) {
    if (d.status === "present" || d.status === "late") t.present++;
    if (d.status === "absent") t.absent++;
    if (d.status === "leave") t.leave++;
    if (d.status === "unpaid") t.unpaid++;
    if (d.status === "late") t.lateDays++;
    if (d.missing) t.missing++;
    for (const k of ["late", "over", "early", "deduct", "extra", "worked"] as const) t[k] += d[k];
  }
  return t;
}

// المسافة بالمتر بين نقطتين على الخريطة
export function meters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2), y = Math.sin((b.lng - a.lng) * r / 2);
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(x * x + Math.cos(a.lat * r) * Math.cos(b.lat * r) * y * y)));
}
