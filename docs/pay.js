// المرتبات والسلف وتقفيل الشهر. بيتحمل قبل app.js وبيستخدم اللي فيه.
const egp = (n) => `<bdi>${n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("en-US")}</bdi> ج`;
const egpText = (n) => n.toLocaleString("en-US") + " ج";
const monthName = (m) => new Date(m + "-01T00:00").toLocaleDateString("ar-EG-u-nu-latn", { month: "long", year: "numeric" });
const dayFull = (d) => new Date(d + "T00:00").toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric", month: "long" });
const METHOD = { cash: "كاش", instapay: "إنستاباي", vodafone: "فودافون كاش", bank: "تحويل بنكي" };
const ITEM = { bonus: "مكافأة", penalty: "جزاء", deduction: "خصم" };
const options = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${t}</option>`).join("");
const dayWord = (n) => (n === 1 ? "يوم" : n === 2 ? "يومين" : n > 2 && n < 11 ? `${n} أيام` : `${n} يوم`);

function slipRows(s, del) {
  const row = (t, n, x = "") => (n ? `<div class="row"><span>${t}</span><span class="act">${x}<span class="${n < 0 ? "late" : ""}">${egp(n)}</span></span></div>` : "");
  return row("المرتب" + (s.days === 30 ? "" : ` (${dayWord(s.days)} من 30)`), s.base) + row(`إضافي ${dur(s.ot)} (+${s.pct}%)`, s.overtime)
    + row(`غياب ${dayWord(s.absentDays)}`, -s.absence) + row(`إجازة من غير مرتب ${dayWord(s.unpaidDays)}`, -s.unpaid) + row(`تأخير وخروج ${dur(s.minutes)}`, -s.late)
    + s.items.map((i) => row(`${ITEM[i.kind]}: ${esc(i.reason)}`, i.kind === "bonus" ? i.amount : -i.amount, del ? `<button data-pay="itemdel" data-id="${i.id}">شيل</button>` : "")).join("")
    + row(`قسط السلفة${s.advanceLeft ? ` <small>(يفضل عليه ${egp(s.advanceLeft)})</small>` : ""}`, -s.advance) + (s.note ? `<div class="row"><small>ملاحظة: ${esc(s.note)}</small></div>` : "");
}
function payCard(e, open) {
  const s = e.slip, a = s.auto, tips = [];
  if (open) {
    if (a.extra && !s.ot) tips.push(`عنده وقت زيادة ${dur(a.extra)} مش محسوب. دوس «راجع» لو عايز تحسبه.`);
    if (s.minutes !== a.minutes) tips.push(`السيستم حسب تأخير وخروج ${dur(a.minutes)}، وإنت اعتمدت ${dur(s.minutes)}.`);
    if (s.absentDays !== a.absent) tips.push(`السيستم حسب غياب ${a.absent} يوم، وإنت اعتمدت ${s.absentDays}.`);
    if (s.advance !== a.advance) tips.push(`قسط السلفة المفروض ${egp(a.advance)}، وإنت غيرته.`);
  }
  if (s.overAdvance) tips.push('<span class="late">قسط السلفة أكتر من 10% من المرتب، وده فوق حد القانون.</span>');
  if (s.overPenalty) tips.push('<span class="late">الجزاءات أكتر من مرتب 5 أيام، وده فوق حد القانون.</span>');
  const act = open ? `<button data-pay="review" data-id="${e.id}">راجع</button><button data-pay="item" data-id="${e.id}">مكافأة أو خصم</button><button data-pay="salary" data-id="${e.id}">غيّر المرتب</button>`
    : e.paid ? `<span class="good">اتدفع ${METHOD[e.paid]} يوم ${dayFull(e.paidOn)}</span><button data-pay="unpaid" data-id="${e.id}">رجّعها</button>` : `<button class="go" data-pay="paid" data-id="${e.id}">سجّل إنه قبض</button>`;
  return `<div class="box"><div class="top"><b style="font-size:18px">${esc(e.name)}</b><b class="net ${s.net < 0 ? "late" : ""}">${egp(s.net)}</b></div>${slipRows(s, open)}${tips.map((t) => `<p class="m" style="margin-top:6px">${t}</p>`).join("")}<div class="act" style="margin-top:12px">${act}</div></div>`;
}
const warn = (t, b = "") => `<div class="row"><span>${t}</span>${b}</div>`;
const PAY_VIEWS = {
  pay: {
    load() { S.f.month ||= monthNow(); return call("m.pay", { month: S.f.month }); },
    draw(d) {
      const x = d.issues, n = x ? x.pending + x.missing.length + x.noSalary.length + x.negative.length : 0;
      const top = `<form class="filters" data-form="pay"><label>الشهر<input type="month" name="month" value="${esc(S.f.month)}" max="${monthNow()}"></label>${d.staff.length ? '<button type="button" data-pay="csv">نزّل ملف Excel</button><button type="button" data-pay="summary">ملخص للحسابات</button>' : ""}</form>
        ${d.prev ? `<div class="box">${warn(`<b>${monthName(d.prev)} لسه ما اتقفلش</b>`, `<button data-pay="go" data-id="${d.prev}">افتحه</button>`)}</div>` : ""}`;
      const todo = !n ? "" : `<h2>${d.ended ? "لازم يخلص قبل التقفيل" : "محتاج مراجعة"}</h2><div class="box">
        ${x.noSalary.map((e) => warn(`<b>${esc(e.name)}</b>: مرتبه مش متسجل`, `<button class="go" data-pay="salary" data-id="${e.id}">سجّل المرتب</button>`)).join("")}
        ${x.pending ? warn(`${x.pending} طلب تعديل بصمة مستني ردك`, '<button data-tab="req">افتح الطلبات</button>') : ""}
        ${x.missing.map((m) => warn(`<b>${esc(m.name)}</b>: بصمة ناقصة يوم ${dayName(m.date)}`, `<button data-fix="${m.id}" data-day="${m.date}" data-name="${esc(m.name)}">كمّلها</button>`)).join("")}
        ${x.negative.map((e) => warn(`<b>${esc(e.name)}</b>: الخصومات أكتر من مرتبه. قلل القسط أو الخصم.`, `<button data-pay="review" data-id="${e.id}">راجع</button>`)).join("")}</div>`;
      const total = d.staff.length ? `<div class="box"><div class="top"><b>إجمالي الصافي</b><b class="net">${egp(d.net)}</b></div>${d.closed ? `<p class="m">اتقفل يوم ${dayFull(d.closed)}. الأرقام ثابتة.</p>` : d.ended ? "" : '<p class="m">الشهر لسه شغال، فالأرقام دي لحد النهارده. بيتقفل من أول يوم في الشهر اللي بعده.</p>'}
        ${d.ended && !d.closed ? `<button class="go" style="width:100%;margin-top:12px" data-pay="close" ${n ? "disabled" : ""}>اقفل ${monthName(d.month)}</button>` : ""}${d.canOpen ? '<button style="margin-top:12px" data-pay="reopen">افتح الشهر تاني</button>' : ""}</div>` : "";
      return top + todo + total + d.staff.map((e) => payCard(e, !d.closed)).join("") + (d.staff.length || n ? "" : '<div class="box">مفيش مرتبات في الشهر ده.</div>')
        + '<p class="m" style="margin-top:12px">سعر اليوم = المرتب ÷ 30، والساعة على حسب طول الشيفت. كل سطر متقرب لأقرب جنيه.</p>';
    },
  },
  adv: {
    load: () => Promise.all([call("m.adv"), S.setup || call("m.setup")]).then(([a, s]) => { S.setup = s; return { list: a.list, staff: s.staff.filter((e) => e.active) }; }),
    draw(d) {
      const on = d.list.filter((a) => a.left).reverse(), off = d.list.filter((a) => !a.left).reverse(), left = on.reduce((t, a) => t + a.left, 0);
      const card = (a) => `<div class="row"><div><b>${esc(a.name)}</b>${a.active ? "" : ' <small class="late">(متوقف)</small>'}<br>${egp(a.amount)} يوم ${dayFull(a.day)} ${METHOD[a.method]}${a.left ? `، <b>باقي ${egp(a.left)}</b><br><small>${a.installment >= a.left ? "تتخصم مرة واحدة" : `القسط ${egp(a.installment)}`} من مرتب ${monthName(a.start)}</small>` : '، <span class="good">اتسددت</span>'}${a.note ? `<br><small>${esc(a.note)}</small>` : ""}
        ${a.paid.map((p) => `<br><small>اتسدد ${egp(p.amount)} ${p.month ? `من مرتب ${monthName(p.month)}` : `كاش يوم ${dayFull(p.day)}`}</small>`).join("")}</div>${a.left ? `<span class="act"><button data-pay="advpay" data-id="${a.id}">دفع بإيده</button><button data-pay="advedit" data-id="${a.id}">غيّر القسط</button>${a.paid.length ? "" : `<button data-pay="advdel" data-id="${a.id}">شيل</button>`}</span>` : ""}</div>`;
      return `<div class="box"><div class="top"><b>إجمالي السلف الباقية</b><b class="net">${egp(left)}</b></div></div>
        <h2>سلفة جديدة</h2><div class="box"><form class="stack" data-form="adv"><label>الموظف${sel("employee", "", "اختار")}</label><div class="two"><label>المبلغ (ج)<input type="number" name="amount" min="1" step="1" inputmode="numeric" required></label><label>القسط في الشهر (ج)<input type="number" name="installment" min="1" step="1" inputmode="numeric" placeholder="فاضي = مرة واحدة"></label>
        <label>تاريخ السلفة<input type="date" name="day" required max="${S.me.today}" value="${S.me.today}"></label><label>أول خصم من مرتب شهر<input type="month" name="start" required value="${monthNow()}"></label></div><label>خدها إزاي<select name="method">${options(METHOD, "cash")}</select></label><label>ملاحظة<input name="note" maxlength="200"></label><button class="go">سجّل السلفة</button></form></div>
        <h2>السلف المفتوحة</h2><div class="box">${on.map(card).join("") || "مفيش سلف مفتوحة."}</div>${off.length ? `<details class="box"><summary>سلف اتسددت (${off.length})</summary>${off.map(card).join("")}</details>` : ""}`;
    },
  },
};
// اللي الموظف بيشوفه عن نفسه
function ownPayHtml(p) {
  const l = p.leave;
  if (!p.slips.length && !p.advances.length && l.total == null) return "";
  return `<h2>المرتب والسلف</h2><details class="box"><summary>اعرض مرتبي وسلفي</summary>${l.total == null ? "" : `<div class="row"><span>إجازات السنة</span><span>خدت ${l.used} من ${l.total} يوم</span></div>`}
    ${p.advances.map((a) => `<div class="row"><span>سلفة ${egp(a.amount)} يوم ${dayFull(a.day)}<br><small>القسط ${egp(Math.min(a.installment, a.left))} من مرتب ${monthName(a.start)}</small></span><b>باقي ${egp(a.left)}</b></div>`).join("")}
    ${p.slips.map((x) => `<details class="row"><summary>${monthName(x.month)}: <b>${egp(x.slip.net)}</b> <small>${x.paid ? "اتدفع" : "لسه ما اتدفعش"}</small></summary>${slipRows(x.slip)}</details>`).join("")}</details>`;
}
function summaryText(d) {
  const t = (l, f = (x) => x.amount) => l.reduce((a, x) => a + f(x), 0), how = d.staff.filter((e) => e.paid), off = t(d.staff, (e) => e.slip.advance);
  return [`مرتبات ${monthName(d.month)}${d.closed ? "" : " (لسه ما اتقفلش)"}`, `إجمالي الصافي: ${egpText(d.net)}`, ...d.staff.map((e) => `- ${e.name}: ${egpText(e.slip.net)}${e.paid ? ` (${METHOD[e.paid]})` : " (لسه ما اتدفعش)"}`),
    ...(how.length ? ["", "اتدفع:", ...Object.keys(METHOD).map((k) => [k, t(how.filter((e) => e.paid === k), (e) => e.slip.net)]).filter((x) => x[1]).map(([k, n]) => `- ${METHOD[k]}: ${egpText(n)}`)] : []),
    "", `سلف اتخصمت من المرتبات: ${egpText(off)}${off ? " (الصافي فوق بعد خصمها، فما تتسجلش مصروف تاني)" : ""}`,
    `سلف جديدة خرجت في الشهر: ${egpText(t(d.flow.given))}`, ...d.flow.given.map((a) => `- ${a.name}: ${egpText(a.amount)} ${METHOD[a.method]}`),
    ...(d.flow.returned.length ? [`سلف الموظفين رجعوها بإيدهم: ${egpText(t(d.flow.returned))}`, ...d.flow.returned.map((a) => `- ${a.name}: ${egpText(a.amount)}`)] : [])].join("\n");
}
const reviewForm = (e) => {
  const s = e.slip, a = s.auto, num = (n, t, v, x = "") => `<label>${t}<input type="number" name="${n}" min="0" ${x} step="1" inputmode="decimal" required value="${v}"></label>`;
  modal(`<h2>مراجعة ${esc(e.name)}</h2><form class="stack" data-form="review"><input type="hidden" name="employee" value="${e.id}">
    <p class="m">السيستم حسب: غياب ${a.absent} يوم، تأخير وخروج ${a.minutes} دقيقة، وقت زيادة ${a.extra} دقيقة. اكتب صفر في اللي عايز تسامح فيه.</p>
    <div class="two">${num("absent", "أيام الغياب اللي تتخصم", s.absentDays, 'step="0.5" max="31"')}${num("minutes", "دقايق التأخير والخروج اللي تتخصم", s.minutes)}${num("ot", "دقايق الإضافي اللي تتحسب", s.ot)}${num("pct", "زيادة ساعة الإضافي %", s.pct, 'max="200"')}${num("advance", "قسط السلفة الشهر ده", s.advance, `max="${s.advance + s.advanceLeft}"`)}${num("days", "أيام المرتب من 30", s.days, 'max="30"')}</div>
    <p class="m">«أيام المرتب» تتغير لو حد بدأ أو مشي في نص الشهر. والإضافي بالقانون زيادته 35% بالنهار و70% بالليل.</p>
    <label>ملاحظة (الموظف بيشوفها)<input name="note" maxlength="200" value="${esc(s.note)}"></label><button class="go">احفظ</button></form>`);
};
function payClick(b) {
  const a = b.dataset.pay, i = b.dataset.id, d = S.data, who = d.staff?.find((e) => e.id === +i), adv = d.list?.find((x) => x.id === +i), post = (op, x, t) => run(async () => { await call(op, x); close(); await reload(); if (t) say(t); }, b);
  if (a === "go") { S.f.month = i; return run(() => open("pay")); }
  if (a === "salary") { const e = who || d.issues.noSalary.find((x) => x.id === +i); return modal(`<h2>مرتب ${esc(e.name)}</h2><form class="stack" data-form="salary"><input type="hidden" name="employee" value="${e.id}"><label>المرتب في الشهر (ج)<input type="number" name="amount" min="0" max="1000000" step="1" inputmode="numeric" required value="${who ? who.slip.salary : ""}"></label><label>من أول شهر<input type="month" name="month" required value="${esc(d.month)}"></label><p class="m">الشهور اللي قبل كده بتفضل بالمرتب القديم.</p><button class="go">احفظ</button></form>`); }
  if (a === "review") return reviewForm(who);
  if (a === "item") return modal(`<h2>مكافأة أو خصم: ${esc(who.name)}</h2><form class="stack" data-form="item"><input type="hidden" name="employee" value="${i}"><label>النوع<select name="kind"><option value="bonus">مكافأة</option><option value="penalty">جزاء</option><option value="deduction">خصم تاني (زي تلف أو مشتريات)</option></select></label><label>المبلغ (ج)<input type="number" name="amount" min="1" step="1" inputmode="numeric" required></label><label>السبب (الموظف بيشوفه)<input name="reason" required maxlength="200"></label><p class="m">هيتحسب على مرتب ${monthName(d.month)}.</p><button class="go">احفظ</button></form>`);
  if (a === "itemdel") return post("m.item.del", { id: i });
  if (a === "paid") return modal(`<h2>${esc(who.name)} قبض ${egp(who.slip.net)}</h2><form class="stack" data-form="paid"><input type="hidden" name="employee" value="${i}"><label>إزاي<select name="method">${options(METHOD, "cash")}</select></label><button class="go">سجّل الدفع</button></form>`);
  if (a === "unpaid") return post("m.paid", { employee: i, month: d.month, method: null });
  if (a === "close") return modal(`<h2>تقفيل ${monthName(d.month)}</h2><p>${d.staff.length} موظفين، إجمالي الصافي <b>${egp(d.net)}</b>.</p><p class="m" style="margin:10px 0">بعد التقفيل الأرقام بتثبت، وأقساط السلف بتتخصم، وكل موظف يشوف كشفه. وأي فرق بعد كده ينزل على الشهر الجديد.</p><button class="go" style="width:100%" data-pay="closeok">اقفل الشهر</button>`);
  if (a === "closeok") return run(async () => { try { await call("m.close", { month: d.month, net: d.net }); } catch (e) { close(); await reload(); throw e; } close(); await reload(); say(`${monthName(d.month)} اتقفل.`); }, b);
  if (a === "reopen") return post("m.reopen", { month: d.month }, "الشهر اتفتح تاني، والأقساط رجعت.");
  if (a === "summary") return modal(`<h2>ملخص للحسابات</h2><p class="link txt" id="lnk">${esc(summaryText(d))}</p><button class="go" style="width:100%;margin-top:10px" data-a="copy">انسخ</button>`);
  if (a === "csv") return saveCsv(`payroll-${d.month}.csv`, [["الموظف", "المرتب", "أيام المرتب", "إضافي", "مكافآت", "أيام غياب", "خصم الغياب", "إجازة من غير مرتب", "دقايق تأخير وخروج", "خصم التأخير", "جزاءات", "خصومات تانية", "قسط السلفة", "باقي السلفة", "الصافي", "الدفع"], ...d.staff.map(({ name, slip: s, paid }) => [name, s.salary, s.days, s.overtime, s.bonus, s.absentDays, s.absence, s.unpaid, s.minutes, s.late, s.penalty, s.deduction, s.advance, s.advanceLeft, s.net, paid ? METHOD[paid] : ""])]);
  if (a === "advdel") return post("m.adv.del", { id: i }, "السلفة اتشالت.");
  if (a === "advpay") return modal(`<h2>${esc(adv.name)} دفع من السلفة</h2><form class="stack" data-form="advpay"><input type="hidden" name="id" value="${i}"><label>المبلغ (ج)<input type="number" name="amount" min="1" max="${adv.left}" step="1" inputmode="numeric" required value="${adv.left}"></label><p class="m">ده للي دفعه بإيده بره المرتب. الباقي عليه ${egp(adv.left)}.</p><button class="go">سجّل</button></form>`);
  if (a === "advedit") return modal(`<h2>قسط ${esc(adv.name)}</h2><form class="stack" data-form="advedit"><input type="hidden" name="id" value="${i}"><label>القسط في الشهر (ج)<input type="number" name="installment" min="1" max="${adv.amount}" step="1" inputmode="numeric" required value="${adv.installment}"></label><label>الخصم من مرتب شهر<input type="month" name="start" required value="${adv.start < monthNow() ? monthNow() : adv.start}"></label><p class="m">عشان توقف الخصم شهر، خلي الشهر ده اللي بعده.</p><button class="go">احفظ</button></form>`);
}
function paySubmit(k, x, b) {
  const post = (op, y, t) => run(async () => { const r = await call(op, y); close(); await reload(); say(typeof t === "function" ? t(r) : t); }, b), month = S.data?.month;
  if (k === "salary") return post("m.salary", x, "المرتب اتحفظ.");
  if (k === "item") return post("m.item", { ...x, month }, "اتحفظ.");
  if (k === "paid") return post("m.paid", { ...x, month }, "اتسجل إنه قبض.");
  if (k === "adv") return post("m.adv.add", x, (r) => "السلفة اتسجلت." + (r.over ? " خد بالك: القسط أكتر من 10% من المرتب، وده فوق حد القانون." : ""));
  if (k === "advpay") return post("m.adv.pay", x, "اتسجل.");
  if (k === "advedit") return post("m.adv.edit", x, "القسط اتغير.");
  if (k === "review") {
    // اللي زي حساب السيستم بيفضل تلقائي، عشان لو بصمة اتصلحت يتحدث لوحده
    const a = S.data.staff.find((e) => e.id === +x.employee).slip.auto, auto = { absent: a.absent, minutes: a.minutes, advance: a.advance, ot: 0, pct: 35, days: 30 };
    for (const n in auto) if (+x[n] === auto[n]) x[n] = null;
    return post("m.review", { ...x, month }, "المراجعة اتحفظت.");
  }
}
