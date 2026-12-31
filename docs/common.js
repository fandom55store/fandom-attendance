const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
class ApiError extends Error { constructor(m, code) { super(m); this.code = code; } }
async function api(op, body = {}) {
  let r;
  try { r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, ...body }) }); }
  catch { throw new ApiError("مفيش اتصال بالنت. اتأكد من النت وجرب تاني.", 0); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(d.error || "حصلت مشكلة. جرب تاني.", r.status);
  return d;
}
const hashParam = (k) => new URLSearchParams(location.hash.slice(1)).get(k);
// مكان الموبايل دلوقتي. بناخد أدق قراية في كام ثانية، والعداد بيبدأ بعد ما الموظف يدوس سماح
const locate = () => new Promise((ok, no) => {
  const g = navigator.geolocation; if (!g) return no(new Error("المتصفح ده مش بيدعم اللوكيشن. افتح الصفحة من Chrome أو Safari."));
  let best = null, timer = 0;
  const end = (e) => { g.clearWatch(w); clearTimeout(timer); best ? ok(best) : no(e); };
  const w = g.watchPosition(({ coords: c }) => {
    if (!best || c.accuracy < best.acc) best = { lat: c.latitude, lng: c.longitude, acc: c.accuracy };
    if (best.acc <= 50) end(); else timer ||= setTimeout(end, 4000);
  }, (e) => end(Object.assign(new Error(e.code === 1 ? "اللوكيشن مقفول للصفحة دي." : "الموبايل ما عرفش يحدد مكانك. شغّل اللوكيشن والواي فاي وجرب تاني."), { denied: e.code === 1 })), { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
});
const clearHash = () => history.replaceState(null, "", location.pathname);
const clock = (m) => (m == null ? "—" : `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, "0")} ${m % 1440 < 720 ? "ص" : "م"}`);
const clockStr = (s) => (s ? clock(+s.slice(0, 2) * 60 + +s.slice(3)) : "—");
const dur = (m) => (m < 60 ? `${m} د` : `${Math.floor(m / 60)} س${m % 60 ? ` ${m % 60} د` : ""}`);
const dayName = (d) => new Date(d + "T00:00").toLocaleDateString("ar-EG-u-nu-latn", { weekday: "short", day: "numeric", month: "numeric" });
const KIND = { in: "حضور", end: "انصراف", break: "خروج شخصي", errand: "مأمورية" };
