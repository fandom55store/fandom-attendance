const code = hashParam("k") || "", place = hashParam("n");
if (!/^f\.\d{1,9}\.[\w-]{22}$/.test(code)) $("app").innerHTML = "<p>افتح الورقة من شاشة المدير، من الإعدادات.</p>";
else {
  $("app").innerHTML = `<button type="button" id="go">اطبع الورقة</button><h1>سجّل حضورك وانصرافك</h1><div id="qr"></div>
    <ol><li>صوّر الكود بكاميرا موبايلك وافتح اللينك.</li><li>لو سألك على اللوكيشن (الموقع)، دوس سماح.</li><li>دوس سجّل حضور أو سجّل انصراف، وحط بصمتك.</li></ol>
    <p class="s">${esc(place)}${place ? ". " : ""}أول مرة؟ اطلب لينك التسجيل من المدير.</p>`;
  const q = qrcode(0, "Q"); q.addData(new URL("./", location.href).href + "#k=" + code); q.make();
  $("qr").innerHTML = q.createSvgTag({ scalable: true, margin: 2 });
  $("go").onclick = () => print();
}
