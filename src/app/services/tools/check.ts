// Self-check: bun src/app/services/tools/check.ts
import QRCode from "qrcode";
import jsQR from "jsqr";
import { b64Enc, b64Dec, binDec, CODECS, crc32, payloadOf } from "./payload";

// crc32 known vectors
if (crc32("") !== "00000000" || crc32("abc") !== "352441c2" ||
    crc32("The quick brown fox jumps over the lazy dog") !== "414fa339")
  throw new Error("crc32 vectors failed");

// codecs roundtrip (UTF-8 included)
for (const s of ["hello world", "測试 éü中文 😀", "", "a\r\nb"])
  for (const c of CODECS) if (c.dec(c.enc(s)) !== s) throw new Error(`roundtrip failed: ${s}`);

// strict decoders reject junk
for (const bad of ["12345", "####"])
  try { b64Dec(bad); throw new Error(`b64Dec accepted ${bad}`); }
  catch (e) { if (!(e instanceof Error) || !/base64|invalid/.test(e.message)) throw e; }
try { binDec("hello"); throw new Error("binDec accepted hello"); }
catch (e) { if (!(e instanceof Error) || e.message !== "bad token") throw e; }

// payload formats
const p = payloadOf;
console.assert(p("wifi", { ssid: 'a"b', password: "p;a", auth: "WPA", hidden: "yes" }) === 'WIFI:T:WPA;S:a\\"b;P:p\\;a;H:true;;', "wifi");
console.assert(p("wifi", { ssid: "x", auth: "nopass" }) === "WIFI:S:x;;", "wifi nopass");
console.assert(p("url", { url: "wtako.net" }) === "https://wtako.net", "url scheme");
console.assert(p("url", { url: "ftp://wtako.net" }) === "ftp://wtako.net", "url passthrough");
console.assert(p("email", { email: "a@b.c", subject: "hi there" }) === "mailto:a@b.c?subject=hi+there", "email");
console.assert(p("sms", { number: "0912", message: "yo" }) === "SMSTO:0912:yo", "sms");
console.assert(p("tel", { number: "123" }) === "tel:123", "tel");
console.assert(p("geo", { lat: "1", lng: "2" }) === "geo:1,2", "geo");
console.assert(p("geo", { lat: "1" }) === "", "geo incomplete");
console.assert(p("mecard", { name: "a;b", url: "u" }) === "MECARD:N:a\\;b;URL:u;END;", "mecard");
console.assert(p("mecard", {}) === "", "mecard empty");
console.assert(p("text", { text: "x" }) === "x", "text");

// full QR roundtrip: build payload → render matrix → jsqr-decode it back
const render = (text: string) => {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "H" });
  const scale = 4, quiet = 4, w = (modules.size + quiet * 2) * scale;
  const data = new Uint8ClampedArray(w * w * 4).fill(255);
  for (let y = 0; y < modules.size; y++)
    for (let x = 0; x < modules.size; x++)
      if (modules.get(x, y))
        for (let dy = 0; dy < scale; dy++)
          for (let dx = 0; dx < scale; dx++) {
            const i = 4 * ((y + quiet) * scale + dy) * w + 4 * ((x + quiet) * scale + dx);
            data[i] = data[i + 1] = data[i + 2] = 0;
          }
  return { data, w };
};
for (const text of ["hello 世界", p("wifi", { ssid: "café", password: "s3cr3t", auth: "WPA" }), "MECARD:N:Doe,John;TEL:123;END;"]) {
  const { data, w } = render(text);
  const r = jsQR(data, w, w);
  if (!r || r.data !== text) throw new Error(`QR roundtrip failed: ${text} → ${r?.data}`);
}

console.log("all checks passed");
