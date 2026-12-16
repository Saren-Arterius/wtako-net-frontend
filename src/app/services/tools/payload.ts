// Pure client-side tool logic (kept out of the page so check.ts can test it).

// ---- encode/decode codecs ----

// IEEE CRC32 (reflected poly), table-driven
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
export const crc32 = (s: string) => {
  let c = 0xffffffff;
  for (const b of new TextEncoder().encode(s)) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
};

export const b64Enc = (s: string) => {
  let bin = "";
  new TextEncoder().encode(s).forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
};
export const b64Dec = (s: string) => {
  const t = s.replace(/\s+/g, "");
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(t))
    throw new Error("bad base64");
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(atob(t), (c) => c.charCodeAt(0))
  );
};
export const binEnc = (s: string) =>
  [...new TextEncoder().encode(s)].map((b) => b.toString(2).padStart(8, "0")).join(" ");
export const binDec = (s: string) =>
  !s.trim() ? "" : new TextDecoder().decode(
    Uint8Array.from(
      s.trim().split(/\s+/).map((t) => {
        if (!/^[01]{1,8}$/.test(t)) throw new Error("bad token");
        return parseInt(t, 2);
      })
    )
  );

// Each field is editable: typing into one decodes it back to plain text,
// which then re-encodes the other three. `enc` never throws; `dec` throws on
// input that isn't valid in that encoding.
export const CODECS = [
  { key: "plain", label: "Plain text", enc: (s: string) => s, dec: (s: string) => s },
  { key: "base64", label: "Base64", enc: b64Enc, dec: b64Dec },
  { key: "url", label: "URL", enc: encodeURIComponent, dec: decodeURIComponent },
  { key: "binary", label: "Binary", enc: binEnc, dec: binDec },
];

// ---- QR payload builders (standard QR content formats) ----

const escWifi = (s: string) => s.replace(/([\\;:,"])/g, "\\$1");
const escMc = (s: string) => s.replace(/([\\;:,])/g, "\\$1");

export const payloadOf = (type: string, f: Record<string, string>): string => {
  switch (type) {
    case "url":
      return f.url ? (/^\w+:/.test(f.url) ? f.url : "https://" + f.url) : "";
    case "tel":
      return f.number ? `tel:${f.number}` : "";
    case "sms":
      return f.number ? `SMSTO:${f.number}:${f.message || ""}` : "";
    case "email": {
      if (!f.email) return "";
      const q = new URLSearchParams();
      if (f.subject) q.set("subject", f.subject);
      if (f.body) q.set("body", f.body);
      const qs = q.toString();
      return `mailto:${f.email}${qs ? "?" + qs : ""}`;
    }
    case "wifi": {
      if (!f.ssid) return "";
      let p = "WIFI:";
      if (f.auth && f.auth !== "nopass") p += `T:${f.auth};`;
      p += `S:${escWifi(f.ssid)};`;
      if (f.auth !== "nopass" && f.password) p += `P:${escWifi(f.password)};`;
      if (f.hidden === "yes") p += "H:true;";
      return p + ";";
    }
    case "geo":
      return f.lat && f.lng ? `geo:${f.lat},${f.lng}` : "";
    case "mecard": {
      let p = "MECARD:";
      if (f.name) p += `N:${escMc(f.name)};`;
      if (f.phone) p += `TEL:${f.phone};`;
      if (f.email) p += `EMAIL:${f.email};`;
      if (f.url) p += `URL:${f.url};`;
      return p.length > 7 ? p + "END;" : "";
    }
    default:
      return f.text || "";
  }
};
