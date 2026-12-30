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
const clearHash = () => history.replaceState(null, "", location.pathname);
const clock = (m) => (m == null ? "—" : `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, "0")} ${m % 1440 < 720 ? "ص" : "م"}`);
const clockStr = (s) => (s ? clock(+s.slice(0, 2) * 60 + +s.slice(3)) : "—");
const dur = (m) => (m < 60 ? `${m} د` : `${Math.floor(m / 60)} س${m % 60 ? ` ${m % 60} د` : ""}`);
const dayName = (d) => new Date(d + "T00:00").toLocaleDateString("ar-EG-u-nu-latn", { weekday: "short", day: "numeric", month: "numeric" });
const KIND = { in: "حضور", end: "انصراف", break: "خروج شخصي", errand: "مأمورية" };
