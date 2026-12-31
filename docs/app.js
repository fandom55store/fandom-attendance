const { startAuthentication, startRegistration } = SimpleWebAuthnBrowser;
const FP = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M10 17a16 16 0 0 1 28 0M8 27a16 16 0 0 1 32-3v6M14 36c2-4 2-7 2-11a8 8 0 0 1 16 0c0 6 0 9-2 14M24 25c0 7-1 12-4 17"/></svg>';
const WD = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
const S = { me: null, tab: "", msg: null, qr: null, prep: null, ticket: null, join: null, retry: null, denied: false, data: null, f: {}, busy: false };
let device = store.get("device"); if (!device) { device = crypto.randomUUID(); store.set("device", device); }
const call = (op, b = {}) => api(op, { token: store.get("token"), ...b });
const app = (h, slim) => { $("app").className = slim ? "slim" : ""; $("app").innerHTML = (S.msg ? `<p class="msg ${S.msg.bad ? "bad" : ""}" role="status">${esc(S.msg.t)}</p>` : "") + h; };
const say = (t, bad) => { S.msg = { t, bad }; };
const monthNow = () => S.me.today.slice(0, 7);

// ---------- البصمة ----------
async function passkey(fn, options) {
  try { return await fn({ optionsJSON: options }); }
  catch (e) {
    if (e.name === "InvalidStateError") throw new Error("الموبايل ده متسجل قبل كده.");
    if (e.name === "NotAllowedError" || e.name === "AbortError") throw new Error(fn === startRegistration
      ? "النافذة اتقفلت قبل ما التسجيل يخلص. دوس الزرار تاني، ولما الجهاز يسألك وافق وكمّل."
      : "البصمة ما كملتش. لو ظهرتلك نافذة فيها اسمك، دوس تاني ووافق وحط صباعك. لو اسمك ما ظهرش، يبقى الموبايل أو المتصفح ده مش متسجل، ومحتاج لينك تسجيل جديد من المدير.");
    throw new Error("الموبايل ما قدرش يفتح البصمة. اتأكد إن قفل الشاشة بالبصمة أو الوش شغال، وافتح الصفحة من Chrome أو Safari.");
  }
}
const PHONE = /Android|iPhone|iPad|Mobile/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const HOW = `<p class="m">${PHONE ? "هتظهرلك نافذة من موبايلك نفسه. وافق عليها، وحط صباعك على المكان اللي بتفتح بيه الموبايل." : "هتظهرلك نافذة من الكمبيوتر نفسه. وافق عليها، واكتب رقم الـ PIN اللي بتفتح بيه الكمبيوتر أو حط بصمتك."}</p>`;
const ready = () => S.prep && Date.now() - S.prep.at < 110000;
const paper = (k) => !!k && k.startsWith("f.");
async function prepare() {
  let loc;
  if (paper(S.qr)) { app('<div class="c box"><h1>بنتأكد إنك في المكان…</h1><p class="m">لو الموبايل سألك على اللوكيشن (الموقع)، دوس سماح.</p></div>', true); loc = await locate(); }
  S.prep = { ...(await api("punch.start", { qr: S.qr || undefined, loc })), at: Date.now() };
}
async function punch(action) {
  if (S.ticket) { const t = S.ticket; S.ticket = null; return done((await api("punch.ticket", { ticket: t.ticket, action })).done); }
  if (!ready()) { if (S.qr && !paper(S.qr)) { S.qr = S.prep = null; throw new Error("الوقت خلص. صوّر الكود تاني."); } await prepare(); }
  const p = S.prep; S.prep = null;
  let response;
  try { response = await passkey(startAuthentication, p.options); } catch (e) { if (Date.now() - p.at < 110000) S.prep = p; throw e; }
  let r;
  try { r = await api("punch.finish", { id: p.id, response, action }); } catch (e) { if (S.qr) { S.qr = null; e.message += " صوّر الكود تاني."; } throw e; }
  store.set("token", r.token);
  if (r.ticket) S.ticket = r; else await done(r.done);
}
async function done(kind) {
  S.qr = S.prep = S.ticket = null; await loadMe();
  say(kind === "in" ? "اتسجل حضورك. يوم سعيد." : kind === "end" ? "اتسجل انصرافك. مع السلامة." : kind === "break" ? "اتسجل خروجك. لما ترجع سجّل رجوعك." : "اتسجلت المأمورية. لما ترجع سجّل رجوعك.");
}
async function loadMe() {
  if (!store.get("token")) return (S.me = null);
  try { S.me = await call("me"); if (!S.tab) S.tab = S.me.role === "manager" ? "today" : "me"; }
  catch (e) { if (e.code !== 401) throw e; store.set("token", null); S.me = null; }
}

// ---------- شاشات الموظف ----------
const buttons = (st) => st === "in"
  ? `<button class="go punch" data-p="end">${FP}سجّل انصراف</button><div class="two"><button data-p="break">خروج شخصي وراجع</button><button data-p="errand">مأمورية شغل</button></div>`
  : `<button class="go punch" data-p="in">${FP}${st === "none" ? "سجّل حضور" : "سجّل رجوعك"}</button>`;
const STATE = { none: "لسه ما سجلتش النهارده", in: "إنت مسجل حضور دلوقتي", break: "إنت في خروج شخصي", errand: "إنت في مأمورية شغل", end: "سجلت انصراف النهارده" };
function status(d) {
  const base = { present: "في الميعاد", late: `<span class="late">متأخر ${dur(d.late)}</span>`, absent: '<span class="late">غايب</span>', leave: "إجازة", unpaid: "إجازة من غير مرتب", holiday: "إجازة رسمية", off: "راحة", none: "—", notyet: "لسه ما سجلش" }[d.status];
  const x = [];
  if (d.over) x.push(`خروج زيادة ${dur(d.over)}`); if (d.early) x.push(`مشي بدري ${dur(d.early)}`); if (d.missing) x.push('<span class="late">بصمة ناقصة</span>');
  if (d.extra) x.push(`وقت زيادة ${dur(d.extra)}`); if (d.remote) x.push("من البيت"); if (d.edited) x.push("معدّل");
  return base + (x.length ? `<br><small>${x.join("، ")}</small>` : "");
}
const sum = (t) => `<div class="nums"><div><b>${t.present}</b><small>حضور</small></div><div><b>${t.absent}</b><small>غياب</small></div><div><b>${t.lateDays}</b><small>تأخير</small></div><div><b>${t.missing}</b><small>بصمة ناقصة</small></div></div>`;
const fixForm = (o) => `<form class="stack" data-form="${o.form}">${o.employee ? `<input type="hidden" name="employee" value="${o.employee}">` : ""}<label>اليوم<input type="date" name="day" required max="${S.me.today}" value="${esc(o.day || S.me.today)}"></label>
  <div class="two"><label>النوع<select name="kind"><option value="check_in">حضور</option><option value="check_out">انصراف</option></select></label><label>الساعة<input type="time" name="time" required></label></div>
  <label>السبب<input name="reason" required maxlength="300"></label><button class="go">${o.go}</button></form>`;
const ST = { pending: "مستني الموافقة", approved: "اتوافق عليه", rejected: "اترفض" };
function vMe() {
  const m = S.me, list = m.days.filter((d) => !["none", "off"].includes(d.status) || d.periods.length).reverse(), t = m.days.at(-1);
  const can = S.ticket || S.qr || m.remote;
  return `<div class="c box"><p class="m">${STATE[m.state]}${m.shift ? `<br>شيفتك من ${clockStr(m.shift.start)} لـ ${clockStr(m.shift.end)}` : ""}</p>
    ${can ? buttons(m.state) + (S.qr || S.ticket ? "" : '<p class="m" style="margin-top:10px">هتتسجل «من البيت».</p>') : '<p style="margin-top:14px"><b>عشان تسجل، صوّر الكود اللي في المكان بكاميرا موبايلك.</b></p>'}
    ${t?.periods.length ? `<div style="margin-top:14px;text-align:start">${t.periods.map((p) => `<div class="row"><span>دخول <b>${clock(p.i)}</b></span><span>${p.o == null ? "" : `${KIND[p.k]} <b>${clock(p.o)}</b>`}</span></div>`).join("")}</div>` : ""}</div>
    <h2>الشهر ده</h2>${sum(m.totals)}
    <div class="box scroll"><table><thead><tr><th>اليوم</th><th>دخول</th><th>انصراف</th><th>الحالة</th></tr></thead><tbody>${list.map((d) => `<tr><td>${dayName(d.date)}</td><td>${clock(d.in)}</td><td>${clock(d.out)}</td><td>${status(d)}</td></tr>`).join("") || '<tr><td colspan="4">لسه مفيش أيام متسجلة.</td></tr>'}</tbody></table></div>
    <h2>نسيت بصمة؟</h2><div class="box">${fixForm({ form: "request", go: "ابعت للمدير" })}${m.requests.map((r) => `<div class="row"><small>${KIND[r.kind.slice(6) === "in" ? "in" : "end"]} ${dayName(r.day)} الساعة ${clockStr(r.time)}</small><small>${ST[r.status]}</small></div>`).join("")}</div>${ownPayHtml(m.pay)}`;
}

// ---------- شاشات المدير ----------
const sel = (n, v, first) => `<select name="${n}" id="f-${n}"><option value="">${first}</option>${S.data.staff.map((e) => `<option value="${e.id}" ${String(v) === String(e.id) ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select>`;
const V = {
  today: {
    load: () => call("m.days", { from: S.me.today, to: S.me.today }),
    draw(d) {
      const r = d.staff.map((e) => ({ ...e, ...e.days[0] })), n = (f) => r.filter(f).length, open = (x) => x.periods.length && x.periods.at(-1).o == null;
      const where = (x) => (!x.periods.length ? "" : open(x) ? '<span class="good">موجود</span>' : { end: "مشي", break: "خروج شخصي", errand: "في مأمورية" }[x.periods.at(-1).k]);
      return `<div class="nums"><div><b>${n(open)}</b><small>موجود</small></div><div><b>${n((x) => x.late)}</b><small>متأخر</small></div><div><b>${n((x) => ["notyet", "absent", "none"].includes(x.status))}</b><small>ما سجلش</small></div><div><b>${S.me.pending}</b><small>طلبات</small></div></div>
      <div class="box scroll"><table><thead><tr><th>الموظف</th><th>دخول</th><th>انصراف</th><th>دلوقتي</th><th>الحالة</th></tr></thead><tbody>${r.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${clock(x.in)}</td><td>${clock(x.periods.at(-1)?.k === "end" ? x.out : null)}</td><td>${where(x)}</td><td>${x.status === "none" ? "<small>لسه ما سجلش موبايله</small>" : status(x)}</td></tr>`).join("")}</tbody></table></div>`;
    },
  },
  hist: {
    load() { S.f.from ||= monthNow() + "-01"; S.f.to ||= S.me.today; return Promise.all([call("m.days", S.f), S.setup || call("m.setup")]).then(([d, s]) => { S.setup = s; return { ...d, rows: d.staff, staff: s.staff.filter((e) => e.tracked) }; }); },
    draw(d) {
      const rows = d.rows.flatMap((e) => e.days.map((x) => ({ ...x, id: e.id, name: e.name }))).filter((x) => (x.periods.length || !["none", "off", "holiday"].includes(x.status)) && (!S.f.only || x.status === "late" || x.status === "absent" || x.missing || x.deduct)).sort((a, b) => b.date.localeCompare(a.date) || a.id - b.id);
      return `<form class="filters" data-form="hist"><label>من<input type="date" name="from" value="${esc(S.f.from)}"></label><label>لـ<input type="date" name="to" value="${esc(S.f.to)}"></label><label>الموظف${sel("employee", S.f.employee, "الكل")}</label><label class="ck"><input type="checkbox" name="only" ${S.f.only ? "checked" : ""}>المشاكل بس</label></form>
      <div class="box scroll"><table><thead><tr><th>اليوم</th><th>الموظف</th><th>دخول</th><th>انصراف</th><th>الحالة</th><th></th></tr></thead><tbody>${rows.slice(0, 400).map((x) => `<tr><td>${dayName(x.date)}</td><td><b>${esc(x.name)}</b></td><td>${clock(x.in)}</td><td>${clock(x.out)}</td><td>${status(x)}${x.personal ? `<br><small>خروج شخصي ${dur(x.personal)}</small>` : ""}</td><td><button data-fix="${x.id}" data-day="${x.date}" data-name="${esc(x.name)}">تعديل</button></td></tr>`).join("") || '<tr><td colspan="6">مفيش سجلات في الفترة دي.</td></tr>'}</tbody></table></div>`;
    },
  },
  month: {
    load() { S.f.month ||= monthNow(); return call("m.month", { month: S.f.month }); },
    draw: (d) => `<form class="filters" data-form="month"><label>الشهر<input type="month" name="month" value="${esc(S.f.month)}" max="${monthNow()}"></label><button type="button" data-a="csv">نزّل ملف Excel</button></form>
      ${d.staff.map((e) => `<div class="box"><b style="font-size:18px">${esc(e.name)}</b><div class="row"><span>حضور ${e.present} يوم، غياب ${e.absent}، إجازة ${e.leave}${e.unpaid ? `، إجازة من غير مرتب ${e.unpaid}` : ""}</span></div>
      ${[[`تأخير (${e.lateDays} يوم)`, e.late], ["خروج شخصي زيادة", e.over], ["مشي بدري", e.early]].filter((x) => x[1]).map((x) => `<div class="row"><span>${x[0]}</span><span>${dur(x[1])}</span></div>`).join("")}
      <div class="row"><b>المقترح للخصم</b><b class="${e.absent || e.deduct ? "late" : ""}">${[e.absent ? `${e.absent} يوم غياب` : "", e.deduct ? dur(e.deduct) : ""].filter(Boolean).join(" + ") || "مفيش"}</b></div>
      ${e.extra ? `<div class="row"><span>وقت زيادة</span><span>${dur(e.extra)}</span></div>` : ""}${e.missing ? `<div class="row late">${e.missing} يوم فيه بصمة ناقصة. صلّحها من السجل قبل ما تحسب.</div>` : ""}</div>`).join("") || '<div class="box">مفيش موظفين.</div>'}
      <p class="m" style="margin-top:12px">ده الوقت بس. الحساب بالفلوس في صفحة المرتبات.</p>`,
  },
  ...PAY_VIEWS,
  req: {
    load: () => call("m.requests"),
    draw: (d) => `<div class="box">${d.list.map((r) => `<div class="row"><div><b>${esc(r.name)}</b>: ${r.kind === "check_in" ? "حضور" : "انصراف"} ${dayName(r.day)} الساعة ${clockStr(r.time)}${r.old ? ` <small>(كان ${clockStr(r.old)})</small>` : ""}<br><small>${esc(r.reason)}</small></div>${r.status === "pending" ? `<span class="act"><button class="go" data-ok="${r.id}">موافقة</button><button data-no="${r.id}">رفض</button></span>` : `<small>${ST[r.status]}</small>`}</div>`).join("") || "مفيش طلبات."}</div>`,
  },
  set: {
    load: () => call("m.setup").then((s) => (S.setup = s)),
    draw: (d) => `<h2>ورقة الكود</h2><p class="m">كود ثابت تطبعه وتعلقه. بيشتغل بس لما الموظف يكون قريب من المكان اللي حفظته.</p><div class="box">${d.places.map((p) => `<div class="row"><div><b>${esc(p.name)}</b><br><small>التسجيل لحد ${p.radius} متر من <a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${+p.lat},${+p.lng}">المكان ده على الخريطة</a></small></div><span class="act"><a class="btn go" target="_blank" href="paper.html#${new URLSearchParams({ k: p.code, n: p.name })}">اطبع الورقة</a><button data-place="${p.id}">احفظ المكان من جديد</button><button data-poff="${p.id}">وقّفها</button></span></div>`).join("")}
        ${d.places.length ? "<details><summary>ضيف مكان تاني</summary>" : ""}<form class="filters" data-form="place"><label>اسم المكان<input name="name" required maxlength="40" value="${d.places.length ? "" : "المكتب"}"></label><label>المسافة المسموحة (متر)<input type="number" name="radius" min="50" max="1000" required value="150"></label><button class="go">احفظ مكان الشغل</button></form><p class="m">دوس «احفظ مكان الشغل» من موبايلك وإنت واقف في المكان. الطباعة بعد كده من أي جهاز.</p>${d.places.length ? "</details>" : ""}</div>
      <h2>الموظفين</h2><div class="box">${d.staff.map((e) => `<div class="row"><div><b>${esc(e.name)}</b> ${e.active ? "" : "<small>(متوقف)</small>"}<br><small>${e.role === "manager" ? "مدير، " : ""}${e.remote ? "بيشتغل من البيت كمان، " : ""}${e.leave == null ? "" : `إجازات ${e.leaveUsed} من ${e.leave}، `}${e.phones ? "موبايله متسجل" : "موبايله لسه مش متسجل"}</small>${e.shared ? `<br><small class="late">نفس الموبايل متسجل لـ ${esc(e.shared)}</small>` : ""}</div><span class="act">${e.active ? `<button data-inv="${e.id}">لينك التسجيل</button>` : ""}<button data-staff="${e.id}">تعديل</button></span></div>`).join("")}<div class="row"><button data-staff="0">ضيف موظف</button></div></div>
      <h2>الشيفتات</h2><div class="box">${d.shifts.map((s) => `<div class="row"><div><b>${esc(s.name)}</b><br><small>${clockStr(s.start)} لـ ${clockStr(s.end)}، سماح ${s.grace} د، خروج شخصي لحد ${s.brk} د<br>الراحة: ${WD.filter((_, i) => !s.days.includes(i)).join("، ") || "مفيش"}</small></div><button data-shift="${s.id}">تعديل</button></div>`).join("")}<div class="row"><button data-shift="0">ضيف شيفت</button></div></div>
      <h2>الإجازات</h2><div class="box"><form class="filters" data-form="off"><label>لمين${sel("employee", "", "الكل (إجازة رسمية)")}</label><label>النوع<select name="kind"><option value="leave">بمرتب</option><option value="unpaid">من غير مرتب</option></select></label><label>من<input type="date" name="from" required></label><label>لـ<input type="date" name="to"></label><label>ملاحظة<input name="note" maxlength="200"></label><button class="go">ضيف إجازة</button></form>${d.off.map((o) => `<div class="row"><span>${dayName(o.day)}: ${esc(o.name || "الكل")} <small>${o.kind === "unpaid" ? "من غير مرتب " : ""}${esc(o.note)}</small></span><button data-offdel="${o.id}">شيل</button></div>`).join("")}</div>
      <h2>شاشة المكان</h2><p class="m">اختيارية، بدل الورقة: كود بيتغير كل 20 ثانية على شاشة. لو عايز تفتح صفحة المدير على كمبيوتر، استخدم «لينك التسجيل» اللي جنب اسمك فوق.</p><div class="box">${d.kiosks.map((k) => `<div class="row"><div><b>${esc(k.name)}</b><br><small>${k.live ? "شغالة دلوقتي" : k.paired ? "مقفولة أو مفيش نت" : "مستنية التشغيل"}</small></div><span class="act"><button data-kiosk="${k.id}">لينك جديد</button><button data-koff="${k.id}">وقّفها</button></span></div>`).join("")}<form class="filters" data-form="kiosk"><label>اسم المكان<input name="name" required maxlength="40"></label><button>ضيف شاشة</button></form></div>`,
  },
};
const TABS = () => [...(S.me.tracked || S.me.role !== "manager" ? [["me", "بصمتي"]] : []), ["today", "النهارده"], ["hist", "السجل"], ["month", "الشهر"], ["pay", "المرتبات"], ["adv", "السلف"], ["req", `الطلبات${S.me.pending ? ` (${S.me.pending})` : ""}`], ["set", "الإعدادات"]];

function modal(h) { $("dlg").innerHTML = h + '<button type="button" data-a="close" style="width:100%;margin-top:10px">رجوع</button>'; if (!$("dlg").open) $("dlg").showModal(); }
function linkBox(title, url, note, wa) { modal(`<h2>${esc(title)}</h2><p class="m">${note}</p><p class="link" id="lnk">${esc(url)}</p><div class="two" style="margin-top:10px"><button class="go" data-a="copy">انسخ اللينك</button>${wa ? `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(wa + "\n" + url)}">ابعته واتساب</a>` : ""}</div>`); }
function staffForm(e) {
  const x = e || { name: "", role: "employee", shift: S.setup.shifts[0]?.id, remote: false, tracked: true, active: true, leave: null };
  modal(`<h2>${e ? "تعديل موظف" : "موظف جديد"}</h2><form class="stack" data-form="staff"><input type="hidden" name="id" value="${e?.id || ""}"><label>الاسم<input name="name" required maxlength="60" value="${esc(x.name)}"></label>
    <label>الشيفت<select name="shift">${S.setup.shifts.map((s) => `<option value="${s.id}" ${s.id === x.shift ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
    <label>رصيد الإجازات بمرتب في السنة (يوم)<input type="number" name="leave" min="0" max="90" step="1" inputmode="numeric" placeholder="فاضي = مش متحدد" value="${x.leave ?? ""}"></label>
    <label class="ck"><input type="checkbox" name="remote" ${x.remote ? "checked" : ""}>مسموح يسجل من البيت</label><label class="ck"><input type="checkbox" name="tracked" ${x.tracked ? "checked" : ""}>بيتحسب له حضور وغياب</label>
    <label class="ck"><input type="checkbox" name="manager" ${x.role === "manager" ? "checked" : ""}>مدير</label><label class="ck"><input type="checkbox" name="active" ${x.active ? "checked" : ""}>شغال معانا</label><button class="go">احفظ</button></form>`);
}
function shiftForm(s) {
  const x = s || { name: "", start: "09:00", end: "17:00", grace: 20, brk: 60, days: [0, 1, 2, 3, 4, 6] };
  modal(`<h2>${s ? "تعديل شيفت" : "شيفت جديد"}</h2><form class="stack" data-form="shift"><input type="hidden" name="id" value="${s?.id || ""}"><label>الاسم<input name="name" required maxlength="40" value="${esc(x.name)}"></label>
    <div class="two"><label>من<input type="time" name="start" required value="${x.start}"></label><label>لـ<input type="time" name="end" required value="${x.end}"></label><label>سماح التأخير (د)<input type="number" name="grace" min="0" max="240" required value="${x.grace}"></label><label>خروج شخصي مسموح (د)<input type="number" name="brk" min="0" max="240" required value="${x.brk}"></label></div>
    <p class="m">أيام الشغل</p><div class="two">${WD.map((w, i) => `<label class="ck"><input type="checkbox" name="days" value="${i}" ${x.days.includes(i) ? "checked" : ""}>${w}</label>`).join("")}</div><button class="go">احفظ</button><p class="m">التعديل بيمشي من دلوقتي، والأيام القديمة اللي فيها بصمات بتفضل بحسابها.</p></form>`);
}
function csv() {
  const h = ["الموظف", "حضور", "غياب", "إجازة بمرتب", "إجازة من غير مرتب", "مرات التأخير", "دقايق التأخير", "خروج شخصي زيادة", "مشي بدري", "إجمالي الدقايق المقترح خصمها", "دقايق زيادة", "بصمة ناقصة"];
  saveCsv(`attendance-${S.f.month}.csv`, [h, ...S.data.staff.map((e) => [e.name, e.present, e.absent, e.leave, e.unpaid, e.lateDays, e.late, e.over, e.early, e.deduct, e.extra, e.missing])]);
}
function saveCsv(name, rows) {
  const q = (v) => { const s = String(v); return '"' + (/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""') + '"'; };
  const t = rows.map((r) => r.map(q).join(",")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + t], { type: "text/csv" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- الرسم ----------
function draw() {
  if (S.join) return app(`<div class="c box"><h1>أهلًا ${esc(S.join.name)}</h1><p class="m">هتسجل ${PHONE ? "بصمة الموبايل ده" : "الكمبيوتر ده"} مرة واحدة بس، وبعدها تدخل منه على طول.</p><button class="go punch" data-a="join">${FP}${PHONE ? "سجّل بصمتك" : "سجّل الكمبيوتر"}</button>${HOW}<p class="m">بصمتك بتفضل على جهازك ومش بتتبعت لينا.</p></div>`, true);
  if (S.retry) return app(`<div class="c box"><h1>لازم نتأكد إنك في المكان</h1><p class="m">${S.denied ? (/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? "افتح إعدادات الآيفون، وبعدها الخصوصية والأمن، وبعدها خدمات الموقع. شغّلها، واختار Safari وخليها «أثناء الاستخدام». وارجع هنا ودوس الزرار." : "دوس على العلامة اللي جنب عنوان الصفحة فوق، وبعدها الأذونات، وبعدها الموقع، واختار سماح. وارجع هنا ودوس الزرار.") : "بنشوف مكانك لحظة التسجيل بس، ومش بنتابعك بعدها."}</p><div class="stack" style="margin-top:14px"><button class="go" data-a="retry">جرب تاني</button><button data-a="home">رجوع</button></div></div>`, true);
  if (S.ticket) return app(`<div class="c box"><h1>أهلًا ${esc(S.ticket.name)}</h1><p class="m">${STATE[S.ticket.state]}</p>${buttons(S.ticket.state)}</div>`, true);
  if (!S.me) return app(S.qr ? `<div class="c box"><h1>تسجيل الحضور</h1><button class="go punch" data-p="">${FP}حط بصمتك</button>${HOW}</div>` : `<div class="c box"><h1>البصمة</h1><p class="m">عشان تسجل حضورك، صوّر الكود اللي في المكان بكاميرا موبايلك.</p><button class="go punch" data-a="login">${FP}ادخل ببصمتك</button>${HOW}<p class="m">أول مرة؟ اطلب من المدير لينك التسجيل.</p></div>`, true);
  const man = S.me.role === "manager", head = `<div class="top"><h1>أهلًا ${esc(S.me.name)}</h1><button data-a="out">خروج</button></div>`;
  if (!man) return app(head + vMe(), true);
  const nav = `<nav class="tabs">${TABS().map(([k, l]) => `<button data-tab="${k}" aria-pressed="${S.tab === k}">${l}</button>`).join("")}</nav>`;
  app(head + nav + (S.tab === "me" ? vMe() : S.data ? V[S.tab].draw(S.data) : '<p class="m">لحظة…</p>'), S.tab === "me");
  document.querySelector(".tabs [aria-pressed=true]").scrollIntoView({ inline: "center", block: "nearest" });
}
async function open(tab) { S.tab = tab; S.data = null; draw(); if (V[tab]) { const d = await V[tab].load(); if (S.tab === tab) S.data = d; } }
const reload = async () => { await loadMe(); if (S.me && V[S.tab]) S.data = await V[S.tab].load(); };
async function run(fn, el) {
  if (S.busy) return; S.busy = true; S.msg = null; if (el) el.disabled = true;
  try { await fn(); } catch (e) { say(e.message, true); if (e.code === 401) { store.set("token", null); S.me = null; } }
  S.busy = false; if (el) el.disabled = false;
  if ($("dlg").open && S.msg?.bad) { $("dlg").querySelector(".msg")?.remove(); $("dlg").insertAdjacentHTML("afterbegin", `<p class="msg bad" role="alert">${esc(S.msg.t)}</p>`); S.msg = null; return; }
  draw(); if (S.msg) scrollTo({ top: 0 });
}
const close = () => $("dlg").open && $("dlg").close();
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("button"); if (!b || b.form && b.type === "submit") return;
  const d = b.dataset, a = d.a;
  if ("p" in d) return run(() => punch(d.p || undefined), b);
  if (d.tab) return run(() => open(d.tab));
  if (a === "close") return close();
  if (a === "copy") return navigator.clipboard.writeText($("lnk").textContent).then(() => (b.textContent = "اتنسخ"), () => getSelection().selectAllChildren($("lnk")));
  if (a === "csv") return csv();
  if (d.pay) return payClick(b);
  if (a === "out") return run(async () => { await call("logout").catch(() => {}); store.set("token", null); S.me = S.data = S.setup = null; S.tab = ""; });
  if (a === "login") return run(async () => { const o = await api("login.start"); const r = await api("login.finish", { id: o.id, response: await passkey(startAuthentication, o.options) }); store.set("token", r.token); await loadMe(); if (V[S.tab]) await open(S.tab); }, b);
  if (a === "join") return run(async () => { const j = S.join; const r = await api("join.finish", { id: j.id, device, response: await passkey(startRegistration, j.options) }); store.set("token", r.token); S.join = null; clearHash(); await loadMe(); if (V[S.tab]) await open(S.tab); say("بصمتك اتسجلت."); }, b);
  if (d.ok || d.no) return run(async () => { await call("m.decide", { id: d.ok || d.no, approve: !!d.ok }); await reload(); }, b);
  if (d.fix) return modal(`<h2>تعديل ${esc(d.name)}</h2>${fixForm({ form: "fix", go: "احفظ التعديل", employee: d.fix, day: d.day })}`);
  if (d.staff) return staffForm(S.setup.staff.find((e) => e.id === +d.staff));
  if (d.shift) return shiftForm(S.setup.shifts.find((e) => e.id === +d.shift));
  if (d.offdel) return run(async () => { await call("m.off.del", { id: d.offdel }); await reload(); }, b);
  if (d.koff) return run(async () => { await call("m.kiosk.off", { id: d.koff }); await reload(); }, b);
  if (d.inv) return run(async () => { const e = S.setup.staff.find((x) => x.id === +d.inv), { code } = await call("m.invite", { id: d.inv }); linkBox("لينك تسجيل " + e.name, new URL("./", location.href.split("#")[0]).href + "#join=" + code, "ابعته للموظف نفسه بس. بيشتغل مرة واحدة ولمدة 7 أيام، ولما يسجل موبايل جديد القديم بيتلغي.", `أهلًا ${e.name}، افتح اللينك ده من موبايلك عشان تسجل بصمتك:`); }, b);
  if (d.poff) return confirm("الورقة المطبوعة هتبطل تشتغل، وهتحتاج تطبع واحدة جديدة. توقفها؟") && run(async () => { await call("m.kiosk.off", { id: d.poff }); await reload(); }, b);
  if (d.place) { const p = S.setup.places.find((x) => x.id === +d.place); return confirm("مكان الشغل هيتغير للمكان اللي إنت واقف فيه دلوقتي. متأكد؟") && savePlace({ id: p.id, radius: p.radius }, b); }
  if (a === "retry") { const k = S.retry; return run(() => scan(k)); }
  if (a === "home") return run(async () => { S.retry = null; await loadMe(); await start(); });
  if (d.kiosk) return run(() => kioskLink({ id: d.kiosk }), b);
});
async function kioskLink(x) { const { code } = await call("m.kiosk", x); linkBox("لينك تشغيل الشاشة", new URL("kiosk.html", location.href.split("#")[0]).href + "#pair=" + code, "افتحه مرة واحدة على التابلت أو الموبايل اللي هيتحط في المكان، وسيبه مفتوح ومتوصل بالشاحن."); await reload(); }
const savePlace = (x, b) => run(async () => { b.textContent = "بنحدد المكان…"; let loc; try { loc = await locate(); } catch (e) { if (e.denied) e.message += " اسمح بيه من إعدادات المتصفح وجرب تاني."; throw e; } await call("m.place", { ...x, loc }); await reload(); say("المكان اتحفظ. افتح «المكان ده على الخريطة» واتأكد إنه صح."); }, b);
document.addEventListener("submit", (ev) => {
  ev.preventDefault(); const f = ev.target, k = f.dataset.form, d = Object.fromEntries(new FormData(f)), b = f.querySelector("button:not([type=button])");
  if (k === "request") run(async () => { await call("request.create", d); await loadMe(); say("الطلب اتبعت للمدير."); }, b);
  if (k === "fix") run(async () => { await call("m.fix", d); close(); await reload(); say("اتعدل."); }, b);
  if (k === "off") run(async () => { await call("m.off.add", d); await reload(); say("الإجازة اتسجلت."); }, b);
  if (k === "kiosk") run(() => kioskLink(d), b);
  if (k === "place") savePlace({ name: d.name, radius: +d.radius }, b);
  if (k === "staff") run(async () => { await call("m.staff", { id: d.id, name: d.name, shift: d.shift, leave: d.leave, remote: !!d.remote, tracked: !!d.tracked, active: !!d.active, role: d.manager ? "manager" : "employee" }); close(); await reload(); say("اتحفظ."); }, b);
  if (k === "shift") run(async () => { await call("m.shift", { ...d, grace: +d.grace, brk: +d.brk, days: new FormData(f).getAll("days").map(Number) }); close(); await reload(); say("اتحفظ."); }, b);
  paySubmit(k, d, b);
});
document.addEventListener("change", (ev) => {
  const f = ev.target.form, k = f?.dataset.form; if (!["hist", "month", "pay"].includes(k)) return;
  const d = Object.fromEntries(new FormData(f)); if (k === "hist") Object.assign(S.f, { from: d.from, to: d.to, employee: d.employee, only: !!d.only }); else S.f.month = d.month;
  run(async () => { S.data = await V[k].load(); });
});
async function start() { if (S.me && !S.qr && S.me.remote) await prepare().catch(() => {}); if (S.me?.role === "manager" && V[S.tab]) await open(S.tab); }
// كود الورقة: المكان بيتأكد الأول، وبعده زرار البصمة. المدير اللي مش بيتحسب له حضور بيدخل على صفحته على طول
async function scan(k) {
  S.retry = null; S.qr = k;
  await loadMe();
  if (S.me?.role === "manager" && !S.me.tracked) { S.qr = null; return start(); }
  try { await prepare(); } catch (e) { S.qr = null; S.retry = k; S.denied = !!e.denied; throw e; }
  if (S.me?.tracked) S.tab = "me";
}
async function boot() {
  const join = hashParam("join"), qr = hashParam("k");
  await run(async () => {
    if (!window.PublicKeyCredential) throw new Error("المتصفح ده مش بيدعم البصمة. افتح الصفحة من Chrome أو Safari.");
    if (join) { S.join = await api("join.start", { code: join }); return; }
    if (paper(qr)) { clearHash(); return scan(qr); }
    if (qr) { clearHash(); S.qr = qr; try { await prepare(); } catch (e) { S.qr = null; await loadMe(); if (S.me && V[S.tab]) await open(S.tab); throw e; } }
    await loadMe(); if (S.me?.tracked && S.qr) S.tab = "me";
    await start();
  });
}
addEventListener("hashchange", () => { if (location.hash) boot(); });
boot();
