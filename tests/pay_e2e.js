// node tests/pay_e2e.js  — دورة المرتبات كاملة. محتاج داتا بيز فاضية والسيرفر شغالين زي e2e.js
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), { execFileSync } = require("child_process"), crypto = require("crypto");
const W = path.join(__dirname, "../docs"), OUT = process.env.OUT || "/tmp", API = "http://localhost:8001/", B = "http://localhost:8080/";
const db = (q) => execFileSync("psql", ["-h", "localhost", "-p", "5544", "-U", "postgres", "-qAtc", q]).toString().trim();
const T = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
http.createServer((q, r) => { let p = q.url.split("?")[0]; if (p === "/") p = "/index.html"; if (p === "/config.js") { r.setHeader("content-type", T[".js"]); return r.end(`window.API="${API}"`); }
  try { const b = fs.readFileSync(path.join(W, p)); r.setHeader("content-type", T[path.extname(p)] || ""); r.end(b); } catch { r.statusCode = 404; r.end(); } }).listen(8080);
let n = 0; const ok = (c, m, x = "") => { if (!c) { console.log("FAIL", m, x); process.exitCode = 1; } else console.log("ok", ++n, m); };
const post = async (op, b) => { const r = await fetch(API, { method: "POST", body: JSON.stringify({ op, ...b }) }); return [r.status, await r.json()]; };
const h = (s) => crypto.createHash("sha256").update(s).digest("base64url");
(async () => {
  db(`insert into private.config values ('rp_id','localhost'),('origins','http://localhost:8080'),('rp_name','x');
    insert into shifts(name,start_time,end_time,grace_minutes,break_minutes,work_days) values('الأساسي','09:00','17:00',20,60,'{0,1,2,3,4,6}');
    insert into employees(name,role,tracked) values('مدير','manager',false); insert into employees(name,shift_id,started_on) select x,1,date_trunc('month',current_date)::date-40 from unnest(array['سارة','كريم','منى']) with ordinality u(x,o) order by o;
    insert into private.sessions values('${h("M")}',1,now()+interval '1 day'),('${h("S")}',2,now()+interval '1 day'),('${h("K")}',3,now()+interval '1 day')`);
  const PM = db("select to_char(date_trunc('month',current_date)-interval '1 day','YYYY-MM')"), CM = db("select to_char(current_date,'YYYY-MM')");
  const D = db(`select string_agg(g::date::text,',' order by g) from generate_series('${PM}-01'::date,date_trunc('month',current_date)-interval '1 day',interval '1 day') g where extract(dow from g)<>5`).split(",");
  const [late, miss, abs, extra, unp] = [D[2], D[3], D[4], D[5], D[6]], at = (d, t) => `('${d} ${t}'::timestamp at time zone 'Africa/Cairo')`;
  db(`insert into attendance(employee_id,work_date,check_in,check_out,out_kind,shift_id) select e,d::date,(d::date+time '09:00') at time zone 'Africa/Cairo',(d::date+time '17:00') at time zone 'Africa/Cairo','end',1 from unnest('{${D}}'::text[]) d, generate_series(2,4) e where not (e=2 and d='${abs}') and not (e=4 and d='${unp}');
    update attendance set check_in=${at(late, "09:45")} where employee_id=2 and work_date='${late}'; update attendance set check_out=null,out_kind=null where employee_id=2 and work_date='${miss}'; update attendance set check_out=${at(extra, "19:00")} where employee_id=3 and work_date='${extra}'`);
  const br = await chromium.launch();
  const user = async (tok, vp) => { const c = await br.newContext({ viewport: vp, locale: "ar-EG", timezoneId: "Africa/Cairo", acceptDownloads: true }), p = await c.newPage(); await c.route(/fonts\.g/, (r) => r.abort()); p.on("pageerror", (e) => ok(false, "page error", e.message));
    await c.addInitScript((t) => localStorage.setItem("token", t), tok); await p.goto(B);
    p.has = async (t, m) => { try { await p.waitForFunction((t) => document.body.innerText.includes(t), t, { timeout: 6000 }); ok(true, m || t); } catch { ok(false, m || t, (await p.innerText("body")).slice(0, 900)); } };
    p.tab = async (t) => { await p.click(`[data-tab=${t}]`); await p.waitForFunction((t) => document.querySelector(`[data-tab=${t}]`)?.getAttribute("aria-pressed") === "true" && !/لحظة/.test(document.body.innerText), t); };
    p.month = async (m) => { await p.fill("[data-form=pay] [name=month]", m); await p.waitForFunction((m) => S.data?.month === m, m); };
    p.send = async (f, v) => { for (const k in v) { const l = `[data-form=${f}] [name=${k}]`; (await p.$eval(l, (e) => e.tagName)) === "SELECT" ? await p.selectOption(l, v[k]) : await p.fill(l, v[k]); } await p.click(`[data-form=${f}] .go`); };
    return p; };
  const m = await user("M", { width: 1000, height: 900 });
  await m.tab("pay"); await m.month(PM); await m.has("مرتبه مش متسجل", "asks for missing salaries"); ok((await m.$$("[data-pay=close]:not([disabled])")).length === 0, "cannot close yet");
  for (const [i, a] of [[2, "6000"], [3, "9000"], [4, "4500"]]) { await m.click(`[data-pay=salary][data-id="${i}"]`); await m.send("salary", { amount: a }); await m.has("المرتب اتحفظ", "salary " + a); }
  await m.has("بصمة ناقصة يوم", "missing punch listed"); await m.screenshot({ path: OUT + "/pay1.png", fullPage: true });
  // طلب معلق من الموظف
  ok((await post("request.create", { token: "S", day: miss, kind: "check_out", time: "17:00", reason: "نسيت" }))[0] === 200, "employee asks for a fix");
  let r = await post("m.pay", { token: "M", month: PM }); ok(r[1].issues.pending === 1 && r[1].issues.missing.length === 1, "pending and missing counted"); const net0 = r[1].net;
  r = await post("m.close", { token: "M", month: PM, net: net0 }); ok(r[0] === 400 && /لازم تخلص/.test(r[1].error), "close refused with open issues", JSON.stringify(r));
  await m.tab("req"); await m.click("[data-ok]"); await m.has("اتوافق عليه");
  // إجازة من غير مرتب، والجمعة ما بتتحسبش
  await m.tab("set"); await m.selectOption("[data-form=off] [name=employee]", "4"); await m.send("off", { kind: "unpaid", from: unp }); await m.has("الإجازة اتسجلت", "unpaid leave");
  const fri = db(`select min(g)::date from generate_series('${PM}-01'::date,'${PM}-07'::date,interval '1 day') g where extract(dow from g)=5`); ok((await post("m.off.add", { token: "M", employee: 4, from: fri }))[0] === 400, "rest day is not leave");
  await m.click('[data-staff="2"]'); await m.fill("dialog [name=leave]", "21"); await m.click("dialog .go"); await m.has("إجازات 0 من 21", "leave balance");
  // السلف
  await m.tab("adv"); await m.send("adv", { employee: "2", amount: "1000", installment: "700", day: PM + "-05", start: PM }); await m.has("أكتر من 10%", "10% warning on advance");
  await m.send("adv", { employee: "3", amount: "2000", installment: "500", day: PM + "-06", start: PM, method: "instapay" }); await m.has("القسط 500 ج", "installment shown");
  await m.click('[data-pay=advpay][data-id="2"]'); await m.send("advpay", { amount: "500" }); await m.has("اتسدد 500", "cash repayment"); await m.screenshot({ path: OUT + "/adv.png", fullPage: true });
  ok((await post("m.adv.pay", { token: "M", id: 2, amount: 1501 }))[0] === 400, "cannot repay more than left"); ok((await post("m.adv.del", { token: "M", id: 2 }))[0] === 400, "paid advance cannot be removed");
  ok((await post("m.adv.add", { token: "M", employee: 3, amount: 100, installment: 200, day: PM + "-06", start: PM, method: "cash" }))[0] === 400, "installment over amount refused"); ok((await post("m.adv.add", { token: "M", employee: 3, amount: "1e9", day: PM + "-06", start: PM, method: "cash" }))[0] === 400, "huge amount refused");
  // مكافأة وجزاء ومراجعة
  await m.tab("pay"); await m.month(PM);
  await m.click('[data-pay=item][data-id="2"]'); await m.send("item", { kind: "bonus", amount: "300", reason: "مجهود <b>كبير</b>" }); await m.has("مجهود <b>كبير</b>", "bonus, reason shown as text");
  await m.click('[data-pay=item][data-id="2"]'); await m.send("item", { kind: "penalty", amount: "1500", reason: "غلطة" }); await m.has("مرتب 5 أيام", "penalty limit warning"); await m.click("[data-pay=itemdel] >> nth=1"); await m.waitForFunction(() => !document.body.innerText.includes("غلطة"));
  await m.has("وقت زيادة 2 س مش محسوب", "extra time waits for approval"); await m.click('[data-pay=review][data-id="3"]'); await m.screenshot({ path: OUT + "/review.png" }); await m.send("review", { ot: "120" }); await m.has("إضافي 2 س", "overtime approved");
  ok(db("select (minutes is null and absent_days is null and advance is null and ot_minutes=120)::text from pay_reviews") === "true", "untouched fields stay automatic");
  r = (await post("m.pay", { token: "M", month: PM }))[1]; const net = Object.fromEntries(r.staff.map((e) => [e.id, e.slip.net]));
  ok(net[2] === 6000 - 200 - 19 - 700 + 300, "Sara: absence, 45 min late, installment, bonus", JSON.stringify(r.staff[0])); ok(net[3] === 9000 - 500 + 101, "Karim: installment and overtime", net[3]); ok(net[4] === 4500 - 150, "Mona: unpaid day", net[4]);
  ok(!r.issues.pending && !r.issues.missing.length && !r.issues.noSalary.length && r.net === net[2] + net[3] + net[4], "nothing left to fix");
  await m.month(PM); await m.tab("pay"); await m.screenshot({ path: OUT + "/pay2.png", fullPage: true });
  // السماح: اكتب صفر
  await m.click('[data-pay=review][data-id="2"]'); await m.send("review", { minutes: "0" }); await m.has("وإنت اعتمدت 0 د", "forgiven lateness is visible"); await m.click('[data-pay=review][data-id="2"]'); await m.send("review", { minutes: "45" }); await m.waitForFunction(() => !document.body.innerText.includes("وإنت اعتمدت 0 د")); ok(db("select count(*) from pay_reviews where employee_id=2") === "0", "back to automatic");
  // الخصم أكبر من المرتب
  await post("m.item", { token: "M", employee: 4, month: PM, kind: "deduction", amount: 9000, reason: "x" }); await m.tab("pay"); await m.has("الخصومات أكتر من مرتبه", "negative salary blocks closing"); ok((await post("m.close", { token: "M", month: PM, net: r.net - 9000 }))[0] === 400, "server refuses negative salary"); await post("m.item.del", { token: "M", id: 3 });
  // التقفيل
  ok((await post("m.close", { token: "M", month: PM, net: r.net + 1 }))[0] === 400, "close refused when numbers changed"); ok((await post("m.close", { token: "M", month: CM, net: 0 }))[0] === 400, "running month cannot close"); ok(db("select count(*) from payroll_months") === "0", "nothing half closed");
  await m.tab("pay"); await m.click("[data-pay=close]"); await m.screenshot({ path: OUT + "/close.png" }); await m.click("[data-pay=closeok]"); await m.has("الأرقام ثابتة", "month closed");
  const left = () => db("select string_agg((amount-(select coalesce(sum(p.amount),0) from advance_payments p where p.advance_id=a.id))::text,',' order by id) from advances a"); ok(left() === "300,1000", "installments taken", left());
  for (const [op, b] of [["m.fix", { employee: 2, day: late, kind: "check_in", time: "09:00", reason: "x" }], ["m.item", { employee: 2, month: PM, kind: "bonus", amount: 5, reason: "x" }], ["m.salary", { employee: 2, month: PM, amount: 1 }], ["m.review", { employee: 2, month: PM, minutes: 0 }], ["m.off.add", { employee: 2, from: abs }], ["m.off.del", { id: 1 }], ["m.adv.add", { employee: 2, amount: 5, day: PM + "-07", start: PM, method: "cash" }]]) { const x = await post(op, { token: "M", ...b }); if (x[0] !== 400 || !/اتقفل/.test(x[1].error)) ok(false, "closed month refuses " + op, JSON.stringify(x)); } ok(true, "closed month cannot change");
  ok(/اتقفل/.test((await post("request.create", { token: "S", day: late, kind: "check_in", time: "09:00", reason: "x" }))[1].error), "employee cannot ask about a closed month"); ok(db("select count(*) from days_off") === "1", "leave kept after refused delete");
  // الدفع والفتح
  await m.click('[data-pay=paid][data-id="2"]'); await m.send("paid", { method: "instapay" }); await m.has("اتدفع إنستاباي", "marked paid"); ok((await post("m.reopen", { token: "M", month: PM }))[0] === 400, "paid month cannot reopen");
  await m.screenshot({ path: OUT + "/pay3.png", fullPage: true }); await m.click("[data-pay=summary]"); const txt = await m.innerText("#lnk"); console.log(txt); ok(txt.includes("إجمالي الصافي: 18,332 ج") && txt.includes("سلف جديدة خرجت في الشهر: 3,000 ج"), "accounts summary"); await m.click("[data-a=close]");
  const [dl] = await Promise.all([m.waitForEvent("download"), m.click("[data-pay=csv]")]); ok(fs.readFileSync(await dl.path(), "utf8").includes('"5381"'), "Excel file");
  // الموظف يشوف كشفه هو بس
  const s = await user("S", { width: 390, height: 800 }); await s.click("summary >> nth=0"); await s.click("summary >> nth=1"); await s.has("5,381", "employee sees own slip"); await s.has("باقي 300", "employee sees own advance"); await s.screenshot({ path: OUT + "/own.png", fullPage: true }); const own = JSON.stringify((await post("me", { token: "S" }))[1]); ok(!/كريم|منى|9000|8601/.test(own), "no one else's pay leaks");
  await m.click("[data-pay=unpaid]"); await m.has("سجّل إنه قبض"); await m.click("[data-pay=reopen]"); await m.has("اتفتح تاني", "reopened"); ok(left() === "1000,1500" && db("select count(*) from payslips") === "0", "installments returned", left());
  // ناس كتير بتقفل في نفس اللحظة
  const all = await Promise.all(Array.from({ length: 8 }, () => post("m.close", { token: "M", month: PM, net: r.net }))); ok(all.filter((x) => x[0] === 200).length === 1 && all.filter((x) => x[0] === 400).length === 7, "closing twice at once is safe", JSON.stringify(all.map((x) => x[0]))); ok(left() === "300,1000", "installments taken once", left());
  // تعديل القسط والمرتب للشهور الجاية
  ok((await post("m.adv.edit", { token: "M", id: 1, installment: 100, start: CM }))[0] === 200, "installment changed"); ok((await post("m.salary", { token: "M", employee: 2, month: CM, amount: 7500 }))[0] === 200, "raise from this month"); const c = (await post("m.pay", { token: "M", month: CM }))[1], o = (await post("m.pay", { token: "M", month: PM }))[1]; ok(c.staff[0].slip.salary === 7500 && c.staff[0].slip.advance === 100 && o.staff[0].slip.salary === 6000, "raise does not touch the closed month");
  await m.setViewportSize({ width: 390, height: 800 }); for (const t of ["pay", "adv"]) { await m.tab(t); await m.screenshot({ path: OUT + `/p_${t}.png`, fullPage: true }); ok((await m.evaluate(() => document.documentElement.scrollWidth)) <= 390, t + " fits phone"); } ok((await s.evaluate(() => document.documentElement.scrollWidth)) <= 390, "own pay fits phone");
  await br.close(); process.exit();
})().catch((e) => { console.log("CRASH", e.message.slice(0, 900)); process.exit(1); });
