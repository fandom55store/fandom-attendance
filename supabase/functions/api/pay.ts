// حساب المرتب. كل المبالغ بالجنيه، وكل سطر بيتقرب لأقرب جنيه عشان المجموع يطلع مظبوط.
export const MONTH_DAYS = 30; // سعر اليوم = المرتب ÷ 30
export const OT_PERCENT = 35; // الزيادة على ساعة الإضافي لو المدير ما غيرهاش
export const ADVANCE_LIMIT = 0.1; // حد القانون لقسط السلفة من المرتب
export const PENALTY_DAYS = 5; // حد القانون للجزاءات في الشهر
export type Item = { id: number; kind: "bonus" | "penalty" | "deduction"; amount: number; reason: string };
export type Advance = { id: number; left: number; installment: number; start: string };
export type Review = { days: number | null; minutes: number | null; absent: number | null; ot: number | null; pct: number | null; advance: number | null; note: string };
export type PayInput = { month: string; salary: number; dayMinutes: number; minutes: number; absent: number; unpaid: number; extra: number; items: Item[]; advances: Advance[]; review: Review | null };

const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
export const dueAdvance = (list: Advance[], month: string) => sum(list.map((a) => (a.start <= month ? Math.min(a.installment, a.left) : 0)));

// توزيع المبلغ على السلف: القسط المستحق لكل سلفة الأول، والزيادة على الأقدم
export function splitAdvance(list: Advance[], month: string, amount: number) {
  const out = new Map<number, number>();
  for (const due of [true, false]) for (const a of list) {
    const room = due ? (a.start <= month ? Math.min(a.installment, a.left) : 0) : a.left - (out.get(a.id) ?? 0), x = Math.min(room, amount);
    if (x > 0) { out.set(a.id, (out.get(a.id) ?? 0) + x); amount -= x; }
  }
  return [...out].map(([id, amount]) => ({ id, amount }));
}

export function payslip(x: PayInput) {
  const v = x.review, daily = x.salary / MONTH_DAYS, minute = daily / x.dayMinutes, of = (k: Item["kind"]) => sum(x.items.filter((i) => i.kind === k).map((i) => i.amount));
  const days = v?.days ?? MONTH_DAYS, minutes = v?.minutes ?? x.minutes, absentDays = v?.absent ?? x.absent, ot = v?.ot ?? 0, pct = v?.pct ?? OT_PERCENT;
  const due = dueAdvance(x.advances, x.month), left = sum(x.advances.map((a) => a.left)), advance = Math.min(v?.advance ?? due, left);
  const base = Math.round(daily * days), overtime = Math.round(minute * ot * (1 + pct / 100)), bonus = of("bonus");
  const absence = Math.round(daily * absentDays), unpaid = Math.round(daily * x.unpaid), late = Math.round(minute * minutes), penalty = of("penalty"), deduction = of("deduction");
  return { salary: x.salary, days, base, ot, pct, overtime, bonus, absentDays, absence, unpaidDays: x.unpaid, unpaid, minutes, late, penalty, deduction, advance, advanceLeft: left - advance,
    items: x.items, note: v?.note ?? "", net: base + overtime + bonus - absence - unpaid - late - penalty - deduction - advance,
    overAdvance: advance > x.salary * ADVANCE_LIMIT, overPenalty: penalty > daily * PENALTY_DAYS,
    auto: { minutes: x.minutes, absent: x.absent, extra: x.extra, advance: due } };
}
export type Slip = ReturnType<typeof payslip>;
