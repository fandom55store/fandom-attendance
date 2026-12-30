let data = null, skew = 0, shown = "", failed = false;
const base = new URL("./", location.href).href;
const fail = (t) => { $("app").innerHTML = `<div><h1>${esc(t)}</h1><p class="m">لينك التشغيل بيتعمل من شاشة المدير، من الإعدادات.</p></div>`; };
async function tick() {
  const kiosk = store.get("kiosk");
  if (!kiosk) return fail("الشاشة دي لسه مش متفعلة");
  try { const d = await api("kiosk.tick", { kiosk }); skew = d.server - Date.now(); data = d; failed = false; }
  catch (e) { failed = true; if (e.code === 401) { store.set("kiosk", null); data = null; return fail("الشاشة دي اتوقفت"); } }
  draw();
}
function draw() {
  if (!data) { if (failed) $("app").innerHTML = '<h1>مفيش نت. بنحاول تاني…</h1>'; return; }
  $("app").innerHTML = `<div><div class="qr" id="qr"></div><div class="bar"><i id="bar"></i></div></div>
    <div><div class="big" id="clk"></div><h1>صوّر الكود بكاميرا موبايلك</h1><p class="m">${esc(data.name)}. الكود بيتغير كل ${data.slot} ثانية.</p>
    ${data.recent.length ? "<h2>آخر تسجيلات</h2>" + data.recent.map((r) => `<div class="row"><b>${esc(r.name)}</b><span>${KIND[r.kind]} ${clockStr(r.time)}</span></div>`).join("") : ""}</div>`;
  shown = ""; frame();
}
function frame() {
  if (!data || !$("qr")) return;
  const now = (Date.now() + skew) / 1000, slot = Math.floor(now / data.slot), code = data.codes[slot - data.first];
  $("bar").style.width = 100 - ((now % data.slot) / data.slot) * 100 + "%";
  $("clk").textContent = new Date(Date.now() + skew).toLocaleTimeString("ar-EG-u-nu-latn", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Cairo" });
  if (code === shown) return;
  shown = code;
  if (!code) { $("qr").innerHTML = '<p style="color:#000;padding:40px;text-align:center">مفيش نت. الكود هيرجع لما النت يرجع.</p>'; return; }
  const q = qrcode(0, "M"); q.addData(base + "#k=" + code); q.make(); $("qr").innerHTML = q.createSvgTag({ scalable: true, margin: 2 });
}
let lock; const awake = async () => { try { lock = await navigator.wakeLock?.request("screen"); } catch {} };
document.addEventListener("visibilitychange", () => { if (!document.hidden) { awake(); tick(); } });
(async () => {
  const code = hashParam("pair");
  if (code) { clearHash(); try { store.set("kiosk", (await api("kiosk.pair", { code })).token); } catch (e) { if (!store.get("kiosk")) return fail(e.message); } }
  awake(); await tick(); setInterval(tick, 30000); setInterval(frame, 250);
})();
