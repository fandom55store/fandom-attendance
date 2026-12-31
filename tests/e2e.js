// node tests/e2e.js  — محتاج الداتا بيز المحلية والسيرفر شغالين (شوف README)
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), { execFileSync } = require("child_process"), crypto = require("crypto");
const W = path.join(__dirname, "../docs"), OUT = process.env.OUT || "/tmp", API = "http://localhost:8001/";
const db = (q) => execFileSync("psql", ["-h", "localhost", "-p", "5544", "-U", "postgres", "-Atc", q]).toString().trim();
const T = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
http.createServer((q, r) => { let p = q.url.split("?")[0]; if (p === "/") p = "/index.html"; if (p === "/config.js") { r.setHeader("content-type", T[".js"]); return r.end(`window.API="${API}"`); }
  try { const b = fs.readFileSync(path.join(W, p)); r.setHeader("content-type", T[path.extname(p)] || ""); r.end(b); } catch { r.statusCode = 404; r.end(); } }).listen(8080);
const B = "http://localhost:8080/"; let n = 0; const ok = (c, m, x = "") => { if (!c) { console.log("FAIL", m, x); process.exitCode = 1; } else console.log("ok", ++n, m); };
const post = async (op, b) => { const r = await fetch(API, { method: "POST", body: JSON.stringify({ op, ...b }), headers: { origin: "http://localhost:8080" } }); return [r.status, await r.json()]; };
(async () => {
  const br = await chromium.launch();
  const user = async (vp = { width: 390, height: 800 }) => {
    const c = await br.newContext({ viewport: vp, locale: "ar-EG", timezoneId: "Africa/Cairo", acceptDownloads: true }), p = await c.newPage();
    await c.route(/fonts\.g/, (r) => r.abort()); p.on("pageerror", (e) => ok(false, "page error", e.message));
    const s = await c.newCDPSession(p); await s.send("WebAuthn.enable");
    await s.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    p.go = async (u) => { await p.goto("about:blank"); await p.goto(B + u); await p.waitForFunction(() => !/لحظة/.test(document.body.innerText)); };
    p.has = async (t, m) => { try { await p.waitForFunction((t) => document.body.innerText.includes(t), t, { timeout: 6000 }); ok(true, m || t); } catch { ok(false, m || t, (await p.innerText("body")).slice(0, 400)); } };
    return p;
  };
  const code = "bootstrap-code", hash = crypto.createHash("sha256").update(code).digest("base64url");
  db(`insert into private.config values ('rp_id','localhost'),('origins','http://localhost:8080'),('rp_name','x');
    insert into shifts(name,start_time,end_time,grace_minutes,break_minutes,work_days) values('الأساسي','09:00','17:00',20,60,'{0,1,2,3,4,6}');
    insert into employees(name,role,tracked) values('مدير','manager',false); insert into employees(name,shift_id) values('سارة',1),('كريم',1),('منى',1);
    insert into private.invites(code_hash,employee_id,expires_at) values('${hash}',1,now()+interval '1 day')`);
  // المدير يسجل
  const m = await user({ width: 1000, height: 900 }); await m.go("#join=" + code); await m.click("[data-a=join]"); await m.has("بصمتك اتسجلت", "manager enrols"); await m.has("سارة");
  const m2 = await user(); await m2.go("#join=" + code); await m2.has("اتستخدم قبل كده", "invite is single use");
  // شاشة المكان
  await m.click("[data-tab=set]"); await m.fill("[data-form=kiosk] [name=name]", "المكتب"); await m.click("[data-form=kiosk] button"); await m.waitForSelector("#lnk"); const kl = await m.innerText("#lnk"); await m.click("[data-a=close]");
  const k = await user({ width: 1100, height: 700 }); await k.go(kl.replace(B, "")); await k.waitForSelector("#qr svg"); ok(true, "kiosk shows QR");
  const qr = () => k.evaluate(() => shown);
  // دعوة موظف وتسجيله
  const invite = async (id) => { await m.click("[data-tab=set]"); await m.click(`[data-inv="${id}"]`); await m.waitForSelector("#lnk"); const l = await m.innerText("#lnk"); await m.click("[data-a=close]"); return l.replace(B, ""); };
  const s = await user(); await s.go(await invite(2)); await s.click("[data-a=join]"); await s.has("أهلًا سارة", "employee enrols");
  ok(!(await s.$("[data-p]")), "office worker gets no button without the QR"); await s.has("صوّر الكود");
  await s.screenshot({ path: OUT + "/e1.png", fullPage: true });
  // حضور بالكود
  await s.go("#k=" + (await qr())); await s.screenshot({ path: OUT + "/e2.png", fullPage: true }); await s.click("[data-p=in]"); await s.has("اتسجل حضورك", "check in with QR"); await s.screenshot({ path: OUT + "/e3.png" }); ok(!s.url().includes("k="), "code removed from address");
  await s.go("#k=" + (await qr())); await s.click("[data-p=break]"); await s.has("لما ترجع", "personal exit");
  await s.go("#k=" + (await qr())); await s.has("سجّل رجوعك"); await s.click("[data-p=in]"); await s.has("اتسجل حضورك", "return");
  await s.go("#k=" + (await qr())); await s.click("[data-p=errand]"); await s.has("مأمورية", "errand");
  ok(db("select count(*) from attendance where employee_id=2") === "2", "two periods stored");
  // من غير جلسة: البصمة الأول وبعدها الاختيار
  await s.evaluate(() => localStorage.removeItem("token")); await s.go("#k=" + (await qr())); await s.click("[data-p]"); await s.has("أهلًا سارة"); await s.click("[data-p=in]"); await s.has("اتسجل حضورك", "signed-out flow works");
  // حماية
  const st = await s.evaluate(() => localStorage.getItem("token")), mt = await m.evaluate(() => localStorage.getItem("token"));
  for (const op of ["m.days", "m.month", "m.requests", "m.setup", "m.fix", "m.staff", "m.invite", "m.shift", "m.off.add", "m.off.del", "m.kiosk", "m.kiosk.off", "m.decide", "m.pay", "m.salary", "m.item", "m.item.del", "m.review", "m.close", "m.reopen", "m.paid", "m.adv", "m.adv.add", "m.adv.edit", "m.adv.pay", "m.adv.del"]) { const [c] = await post(op, { token: st, id: 1, name: "x" }); if (c !== 403) ok(false, "employee blocked from " + op, c); const [d] = await post(op, {}); if (d !== 401) ok(false, "anon blocked " + op, d); } ok(true, "manager operations closed to staff and strangers");
  ok((await post("me", { token: "x" }))[0] === 401, "bad token refused"); ok((await post("constructor", {}))[0] === 404, "unknown op refused");
  const old = await qr(); const [ki, sl] = old.split("."); ok((await post("punch.start", { qr: `${ki}.${sl}.AAAAAAAAAAAAAAAAAAAAAA` }))[0] === 400, "forged QR refused");
  await new Promise((r) => setTimeout(r, 1000));
  const sec = db("select value from private.config where key='qr_secret'"), o = `1.${+sl - 5}`, stale = o + "." + crypto.createHmac("sha256", sec).update(o).digest().subarray(0, 16).toString("base64url");
  const x = await post("punch.start", { qr: stale }); ok(x[0] === 400 && /قديم/.test(x[1].error), "old QR photo refused", JSON.stringify(x));
  await s.go("#k=" + stale); await s.has("الكود ده قديم", "stale QR explained");
  // موظف المكتب يحاول من غير كود عن طريق السيرفر مباشرة
  const r = await s.evaluate(async () => { const a = await api("punch.start"); const resp = await startAuthentication({ optionsJSON: a.options }); try { await api("punch.finish", { id: a.id, response: resp, action: "end" }); return "ALLOWED"; } catch (e) { const again = await api("punch.finish", { id: a.id, response: resp, action: "end" }).catch((e) => e.message); return e.message + "|" + again; } });
  ok(/لازم تصوّر/.test(r) && /الوقت خلص/.test(r), "no-QR punch and replay refused at server", r);
  // نفس الموبايل لموظف تاني
  await s.go(await invite(3)); await s.click("[data-a=join]"); await s.has("أهلًا كريم"); await m.click("[data-tab=set]"); await m.has("نفس الموبايل متسجل", "shared phone flagged");
  // شغل من البيت
  await m.click('[data-staff="4"]'); await m.check("[name=remote]"); await m.screenshot({ path: OUT + "/m0.png" }); await m.click("[data-form=staff] .go"); await m.has("اتحفظ"); const w = await user(); await w.go(await invite(4)); await w.click("[data-a=join]"); await w.has("أهلًا منى"); await w.has("من البيت"); await w.click("[data-p=in]"); await w.has("اتسجل حضورك", "work from home punch"); ok(db("select in_remote from attendance where employee_id=4") === "t", "marked as remote");
  // أيام قديمة للحساب والطلبات
  db(`update employees set started_on = current_date - 12; insert into attendance(employee_id,work_date,check_in,check_out,out_kind,shift_id) select 2, d, (d+time '09:35') at time zone 'Africa/Cairo', (d+time '17:00') at time zone 'Africa/Cairo','end',1 from (select max(g)::date d from generate_series(current_date-8,current_date-1,interval '1 day') g where extract(dow from g)<>5) x`);
  const D = db("select max(g)::date from generate_series(current_date-9,current_date-1,interval '1 day') g where extract(dow from g)<>5 and g::date<>(select min(work_date) from attendance where employee_id=2)");
  await w.go(""); await w.fill("[name=day]", D); await w.selectOption("[name=kind]", "check_in"); await w.fill("[name=time]", "09:05"); await w.fill("[name=reason]", "<img src=x onerror=alert(1)>"); await w.click("[data-form=request] .go"); await w.has("الطلب اتبعت", "correction request");
  await m.go(""); await m.has("سارة"); await m.screenshot({ path: OUT + "/m1.png", fullPage: true }); await m.click("[data-tab=req]"); await m.has("<img src=x", "reason shown as text"); await m.screenshot({ path: OUT + "/m4.png", fullPage: true }); await m.click("[data-ok]"); await m.has("اتوافق عليه", "approved");
  ok(db(`select to_char(check_in at time zone 'Africa/Cairo','HH24:MI') from attendance where employee_id=4 and work_date='${D}'`) === "09:05", "time applied");
  await m.click("[data-tab=hist]"); await m.fill("[name=from]", db("select current_date-12")); await m.dispatchEvent("[name=from]", "change"); await m.has("متأخر 35 د", "late minutes in history"); await m.has("غايب"); await m.screenshot({ path: OUT + "/m2.png", fullPage: true });
  await m.click(`[data-fix="4"][data-day="${D}"]`); await m.selectOption("dialog [name=kind]", "check_out"); await m.fill("dialog [name=time]", "08:00"); await m.fill("dialog [name=reason]", "x"); await m.click("dialog .go"); await m.has("الانصراف لازم يبقى بعد", "impossible time refused");
  await m.fill("dialog [name=time]", "17:00"); await m.click("dialog .go"); await m.has("اتعدل", "manager fix");
  await m.click("[data-tab=month]"); await m.has("المقترح للخصم"); await m.screenshot({ path: OUT + "/m3.png", fullPage: true }); const [dl] = await Promise.all([m.waitForEvent("download"), m.click("[data-a=csv]")]); ok(fs.readFileSync(await dl.path(), "utf8").includes("كريم"), "Excel file");
  // إجازة وشيفت
  await m.click("[data-tab=set]"); await m.fill("[data-form=off] [name=from]", D); await m.click("[data-form=off] .go"); await m.has("الإجازة اتسجلت"); await m.click("[data-offdel]"); await m.click("[data-shift='1']"); await m.fill("[name=start]", "10:00"); await m.click("[data-form=shift] .go"); await m.has("10:00 ص");
  ok(db("select string_agg(active::text||shift_n,',' order by id) from (select s.id,active,(select count(*) from employees where shift_id=s.id) shift_n from shifts s) z") === "false0,true3", "shift edit keeps the old version"); await m.screenshot({ path: OUT + "/m5.png", fullPage: true });
  // نافذة البصمة اتقفلت أو الموبايل مش متسجل: الكلام يقول يعمل إيه
  const np = await user(); const closed = () => np.evaluate(() => { navigator.credentials.get = navigator.credentials.create = () => Promise.reject(new DOMException("", "NotAllowedError")); });
  await np.go(""); await np.has("نافذة من الكمبيوتر نفسه", "login explains the window on a computer"); ok(await np.evaluate(() => typeof PHONE === "boolean" && PHONE === false), "computer is not treated as a phone"); { const c = await br.newContext({ ...require("playwright").devices["Pixel 7"] }), q = await c.newPage(); await c.route(/fonts\.g/, (r) => r.abort()); await q.goto(B); await q.waitForFunction(() => document.body.innerText.includes("نافذة من موبايلك نفسه"), null, { timeout: 6000 }).then(() => ok(true, "phone wording on a phone"), () => ok(false, "phone wording on a phone")); await c.close(); } await closed(); await np.click("[data-a=login]"); await np.has("محتاج لينك تسجيل جديد", "failed login says what to do"); await np.screenshot({ path: OUT + "/x1.png", fullPage: true });
  await np.go(await invite(4)); await closed(); await np.click("[data-a=join]"); await np.has("قبل ما التسجيل يخلص", "failed enrolment says what to do"); await np.go(np.url().replace(B, "")); await np.click("[data-a=join]"); await np.has("أهلًا", "same link works after a failed try");
  // إيقاف
  await m.click('[data-staff="4"]'); await m.uncheck("dialog [name=active]"); await m.click("dialog .go"); await m.has("متوقف"); await w.go(""); await w.has("ادخل ببصمتك", "deactivated staff signed out"); await w.click("[data-a=login]"); await w.has("مش متسجلة", "their passkey stops working");
  await m.click('[data-staff="1"]'); await m.uncheck("dialog [name=manager]"); await m.click("dialog .go"); await m.has("مينفعش توقف نفسك", "manager cannot lock themselves out"); await m.click("[data-a=close]");
  await k.reload(); await k.waitForSelector("#qr svg"); await k.has("آخر تسجيلات"); await k.screenshot({ path: OUT + "/k.png" });
  await m.click("[data-koff]"); await k.reload(); await k.has("اتوقفت", "kiosk can be switched off");
  const cors = await fetch(API, { method: "OPTIONS", headers: { origin: "https://evil.example" } }); ok(!cors.headers.get("access-control-allow-origin"), "other sites blocked");
  for (const p of [s, w]) ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, "fits phone width");
  await m.setViewportSize({ width: 390, height: 800 }); for (const t of ["today", "hist", "month", "set"]) { await m.click(`[data-tab=${t}]`); await m.waitForTimeout(400); ok((await m.evaluate(() => document.documentElement.scrollWidth)) <= 390, t + " fits phone"); if (t === "today" || t === "hist") await m.screenshot({ path: OUT + `/p_${t}.png` }); }
  await br.close(); process.exit();
})().catch((e) => { console.log("CRASH", e.message.slice(0, 600)); process.exit(1); });
