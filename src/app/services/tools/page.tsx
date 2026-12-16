"use client";

// Fully client-side tools: nothing is sent anywhere.

import { Layout } from "@/components/Layout";
import { ContentPageHeader } from "@/components/ContentPageHeader";
import { store } from "@/store/store";
import { observer } from "mobx-react-lite";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { md5 } from "js-md5";
import { sha3_224, sha3_256, sha3_384, sha3_512 } from "js-sha3";
import jsQR from "jsqr";
import QRCode from "qrcode";
import { CODECS, crc32, payloadOf } from "./payload";

const inputCls =
  "w-full px-4 py-3 rounded-lg bg-white/5 border border-white/10 text-subtitle placeholder-subtitle/40 focus:outline-none focus:border-highlight/50 transition-colors";
const selectCls =
  "px-4 py-2 rounded-lg bg-white/5 border border-white/10 text-subtitle focus:outline-none focus:border-highlight/50 transition-colors";
const cardCls =
  "bg-white/4 rounded-none sm:rounded-xl backdrop-blur-md p-6 -mx-6 sm:mx-0 border border-white/10";

const CopyButton = observer(({ text }: { text: string }) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1000);
        } catch {
          // Silent fail for non-critical action
        }
      }}
      className="px-4 py-2 w-28 bg-white/10 text-subtitle rounded-lg hover:bg-white/20 transition-colors shrink-0 self-stretch"
    >
      {copied ? store.t("Copied") : store.t("Copy")}
    </button>
  );
});

// ========== Encode/Decode ==========

const EncodeTab = observer(() => {
  // Plain text is the single source of truth; every field shows enc(text)
  // unless it's the one currently being edited.
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ key: string; value: string; invalid: boolean }>({
    key: "plain",
    value: "",
    invalid: false,
  });

  const onChange = (codec: (typeof CODECS)[number], value: string) => {
    try {
      setText(codec.dec(value));
      setEditing({ key: codec.key, value, invalid: false });
    } catch {
      // invalid in this encoding: keep last valid text, flag this field red
      setEditing({ key: codec.key, value, invalid: true });
    }
  };

  return (
    <div className={`${cardCls} space-y-4`}>
      {CODECS.map((c) => {
        const editingThis = editing.key === c.key;
        const value = editingThis ? editing.value : text ? c.enc(text) : "";
        return (
          <div key={c.key} className="flex items-start gap-2">
            <span className="w-20 pt-3 text-subtitle/80 shrink-0">{store.t(c.label)}</span>
            <textarea
              value={value}
              onChange={(e) => onChange(c, e.target.value)}
              rows={2}
              spellCheck={false}
              className={`${inputCls} font-mono resize-y ${editingThis && editing.invalid ? "text-red-300" : ""}`}
            />
            <CopyButton text={value} />
          </div>
        );
      })}
      {editing.invalid && (
        <p className="text-red-300 text-sm">{store.t("Invalid input")}</p>
      )}
    </div>
  );
});

// ========== Hashing ==========

const toHex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const subtleHex = (algo: string) => async (s: string) =>
  toHex(await crypto.subtle.digest(algo, new TextEncoder().encode(s)));

const HASHES: { label: string; hex: (s: string) => Promise<string> }[] = [
  { label: "CRC32", hex: async (s) => crc32(s) },
  { label: "MD5", hex: async (s) => md5(s) },
  { label: "SHA-1", hex: subtleHex("SHA-1") },
  { label: "SHA-256", hex: subtleHex("SHA-256") },
  { label: "SHA-384", hex: subtleHex("SHA-384") },
  { label: "SHA-512", hex: subtleHex("SHA-512") },
  { label: "SHA3-224", hex: async (s) => sha3_224(s) },
  { label: "SHA3-256", hex: async (s) => sha3_256(s) },
  { label: "SHA3-384", hex: async (s) => sha3_384(s) },
  { label: "SHA3-512", hex: async (s) => sha3_512(s) },
];

const HashTab = observer(() => {
  const [input, setInput] = useState("");
  const [digests, setDigests] = useState<string[]>([]);

  useEffect(() => {
    if (!input) {
      setDigests([]);
      return;
    }
    let dead = false;
    Promise.all(HASHES.map((h) => h.hex(input).catch(() => ""))).then(
      (d) => !dead && setDigests(d)
    );
    return () => {
      dead = true;
    };
  }, [input]);

  return (
    <div className={`${cardCls} space-y-4`}>
      <textarea
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder={store.t("Input")}
        rows={4}
        className={`${inputCls} font-mono resize-y`}
      />
      {HASHES.map((h, i) => (
        <div key={h.label} className="flex items-start gap-2">
          <span className="w-20 pt-3 text-subtitle/80 shrink-0">{h.label}</span>
          <textarea
            readOnly
            value={digests[i] ?? ""}
            rows={2}
            className={`${inputCls} font-mono resize-none break-all`}
          />
          <CopyButton text={digests[i] ?? ""} />
        </div>
      ))}
    </div>
  );
});

// ========== QRCode ==========

type QField = { k: string; label: string; area?: boolean; opts?: string[]; ph?: string };

const QR_TYPES: Record<string, { label: string; fields: QField[] }> = {
  text: { label: "Text", fields: [{ k: "text", label: "Text", area: true }] },
  url: { label: "URL", fields: [{ k: "url", label: "URL", ph: "https://..." }] },
  wifi: {
    label: "Wi-Fi",
    fields: [
      { k: "ssid", label: "SSID" },
      { k: "password", label: "Password" },
      { k: "auth", label: "Encryption", opts: ["WPA", "WEP", "nopass"] },
      { k: "hidden", label: "Hidden network", opts: ["no", "yes"] },
    ],
  },
  email: {
    label: "Email",
    fields: [
      { k: "email", label: "Email address" },
      { k: "subject", label: "Subject" },
      { k: "body", label: "Body", area: true },
    ],
  },
  sms: {
    label: "SMS",
    fields: [
      { k: "number", label: "Phone number" },
      { k: "message", label: "Message", area: true },
    ],
  },
  tel: { label: "Phone", fields: [{ k: "number", label: "Phone number" }] },
  geo: {
    label: "Geo",
    fields: [
      { k: "lat", label: "Latitude", ph: "25.034" },
      { k: "lng", label: "Longitude", ph: "121.564" },
    ],
  },
  mecard: {
    label: "MeCard",
    fields: [
      { k: "name", label: "Name" },
      { k: "phone", label: "Phone number" },
      { k: "email", label: "Email address" },
      { k: "url", label: "URL" },
    ],
  },
};


// eslint-disable-next-line @typescript-eslint/no-explicit-any
let detector: any = null;
let detectorTried = false;
const getDetector = () => {
  if (!detectorTried) {
    detectorTried = true;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const BD = (window as any).BarcodeDetector;
      if (BD) detector = new BD({ formats: ["qr_code"] });
    } catch {
      detector = null;
    }
  }
  return detector;
};

const scanImage = async (src: CanvasImageSource, w: number, h: number): Promise<string | null> => {
  if (!w || !h) return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h);
  const d = getDetector();
  if (d) {
    const r = await d.detect(c);
    return r.length ? r[0].value : null;
  }
  const img = ctx.getImageData(0, 0, w, h);
  return jsQR(img.data, w, h)?.data ?? null;
};

const QRTab = observer(() => {
  const [type, setType] = useState("text");
  const [f, setF] = useState<Record<string, string>>({});
  const [ecc, setEcc] = useState("M");
  const [decoded, setDecoded] = useState("");
  const [decodeErr, setDecodeErr] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [cam, setCam] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const previewUrlRef = useRef("");

  const payload = useMemo(() => payloadOf(type, f), [type, f]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    if (!payload) {
      c.getContext("2d")?.clearRect(0, 0, c.width, c.height);
      return;
    }
    QRCode.toCanvas(c, payload, { errorCorrectionLevel: ecc as "L" | "M" | "Q" | "H", margin: 2 }).catch(() => {});
  }, [payload, ecc]);

  const pick = useCallback((file: File | null) => {
    if (!file) return;
    setDecodeErr("");
    setDecoded("");
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    if (file.type.startsWith("image/")) {
      previewUrlRef.current = URL.createObjectURL(file);
      setPreview(previewUrlRef.current);
    }
    return (async () => {
      try {
        const bmp = await createImageBitmap(file);
        const text = await scanImage(bmp, bmp.width, bmp.height);
        bmp.close();
        if (text) setDecoded(text);
        else setDecodeErr(store.t("No QR code found"));
      } catch {
        setDecodeErr(store.t("No QR code found"));
      }
    })();
  }, []);

  // paste anywhere on the page decodes like roast-me
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = e.clipboardData?.files[0];
      if (file) pick(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [pick]);

  const stopCam = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCam(false);
  }, []);

  const startCam = async () => {
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      setCam(true);
    } catch {
      setDecodeErr(store.t("Camera unavailable"));
    }
  };

  useEffect(() => {
    if (!cam) return;
    const v = videoRef.current;
    if (!v || !streamRef.current) return;
    v.srcObject = streamRef.current;
    v.play();
    const timer = setInterval(async () => {
      const el = videoRef.current;
      if (!el) return;
      const text = await scanImage(el, el.videoWidth, el.videoHeight);
      if (text) {
        setDecoded(text);
        // freeze the frame so the decoded image stays visible after the camera stops
        const c = document.createElement("canvas");
        c.width = el.videoWidth;
        c.height = el.videoHeight;
        c.getContext("2d")?.drawImage(el, 0, 0);
        setPreview(c.toDataURL("image/jpeg", 0.7));
        stopCam();
      }
    }, 400);
    return () => clearInterval(timer);
  }, [cam, stopCam]);

  useEffect(() => () => {
    stopCam();
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, [stopCam]);

  const download = () => {
    const c = canvasRef.current;
    if (!c || !payload) return;
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = "qrcode.png";
    a.click();
  };

  return (
    <div className="grid lg:grid-cols-2 gap-6">
      {/* Generate */}
      <div className={`${cardCls} space-y-4`}>
        <h2 className="text-xl text-highlight">{store.t("Generate")}</h2>
        <div className="flex flex-wrap gap-3">
          <select value={type} onChange={(e) => setType(e.target.value)} className={selectCls}>
            {Object.entries(QR_TYPES).map(([k, v]) => (
              <option key={k} value={k} className="bg-black/80">
                {store.t(v.label)}
              </option>
            ))}
          </select>
          <select value={ecc} onChange={(e) => setEcc(e.target.value)} className={selectCls}>
            {["L", "M", "Q", "H"].map((l) => (
              <option key={l} value={l} className="bg-black/80">
                ECC {l}
              </option>
            ))}
          </select>
        </div>
        {QR_TYPES[type].fields.map((fd) => (
          <div key={fd.k} className="flex flex-col gap-1">
            <label className="text-subtitle/60 text-sm">{store.t(fd.label)}</label>
            {fd.opts ? (
              <select
                value={f[fd.k] ?? fd.opts[0]}
                onChange={(e) => setF({ ...f, [fd.k]: e.target.value })}
                className={selectCls}
              >
                {fd.opts.map((o) => (
                  <option key={o} value={o} className="bg-black/80">
                    {store.t(o)}
                  </option>
                ))}
              </select>
            ) : fd.area ? (
              <textarea
                value={f[fd.k] ?? ""}
                onChange={(e) => setF({ ...f, [fd.k]: e.target.value })}
                rows={2}
                className={`${inputCls} resize-y`}
              />
            ) : (
              <input
                type="text"
                value={f[fd.k] ?? ""}
                onChange={(e) => setF({ ...f, [fd.k]: e.target.value })}
                placeholder={fd.ph}
                className={inputCls}
              />
            )}
          </div>
        ))}
        <div className="flex justify-center">
          <canvas ref={canvasRef} className="max-w-full rounded-lg bg-white" />
        </div>
        <button
          onClick={download}
          disabled={!payload}
          className="px-6 py-2 bg-highlight text-white rounded-lg hover:bg-highlight/80 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {store.t("Download PNG")}
        </button>
      </div>

      {/* Decode */}
      <div className={`${cardCls} space-y-4`}>
        <h2 className="text-xl text-highlight">{store.t("Decode")}</h2>
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            pick(e.dataTransfer.files[0] ?? null);
          }}
          className={`flex flex-col items-center justify-center h-64 rounded-lg border border-dashed cursor-pointer transition-colors overflow-hidden relative ${
            dragOver ? "border-highlight/60 bg-white/10" : "border-white/20 bg-white/5 hover:border-highlight/50"
          }`}
        >
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              pick(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
            className="hidden"
          />
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video ref={videoRef} playsInline muted className={`absolute inset-0 w-full h-full object-cover ${cam ? "" : "hidden"}`} />
          {!cam && preview && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="absolute inset-0 w-full h-full object-contain" />
          )}
          {!cam && !preview && (
            <span className="text-sm text-subtitle/40 text-center px-4">
              {store.t("Drop, click, paste (Ctrl+V) a QR image, or use the camera")}
            </span>
          )}
        </label>
        <div className="flex gap-3 justify-center">
          {cam ? (
            <button
              onClick={stopCam}
              className="px-6 py-2 bg-red-500/30 text-red-100 rounded-lg hover:bg-red-500/40 transition-colors"
            >
              {store.t("Stop camera")}
            </button>
          ) : (
            <button
              onClick={startCam}
              className="px-6 py-2 bg-white/10 text-subtitle rounded-lg hover:bg-white/20 transition-colors"
            >
              {store.t("Camera")}
            </button>
          )}
        </div>
        {decodeErr && (
          <div className="p-3 bg-red-500/20 rounded-lg border border-red-500/30">
            <p className="text-subtitle text-sm text-red-200">{decodeErr}</p>
          </div>
        )}
        {decoded && (
          <div className="space-y-2">
            <span className="text-subtitle/60 text-sm">{store.t("Decoded")}</span>
            <div className="flex items-start gap-2">
              <textarea readOnly value={decoded} rows={3} className={`${inputCls} font-mono resize-none`} />
              <CopyButton text={decoded} />

            </div>
          </div>
        )}
      </div>
    </div>
  );
});

// ========== Page ==========

const TABS = [
  { key: "encode", label: "Encode/Decode" },
  { key: "hash", label: "Hashing" },
  { key: "qr", label: "QRCode" },
] as const;

const ToolsPage = observer(() => {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("encode");

  useEffect(() => {
    // no Suspense boundary above this page, so read the query directly (as the
    // services page does) instead of useSearchParams()
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t && TABS.some((x) => x.key === t)) setTab(t as typeof tab);
  }, []);

  const changeTab = (key: string) => {
    setTab(key as typeof tab);
    const url = new URL(window.location.href);
    if (key === "encode") url.searchParams.delete("tab");
    else url.searchParams.set("tab", key);
    if (url.href !== window.location.href) window.history.pushState({}, "", url.toString());
  };

  return (
    <Layout>
      <div className="space-y-8">
        <ContentPageHeader
          title="Codec and QR Tools"
          subtitle="Local client-side tools, nothing leaves your browser"
          filterOptions={TABS}
          filterKey={tab}
          onFilterChange={changeTab}
          sortByLatest={false}
          onSortToggle={() => {}}
          hideSortButton={true}
        />

        {tab === "encode" && <EncodeTab />}
        {tab === "hash" && <HashTab />}
        {tab === "qr" && <QRTab />}
      </div>
    </Layout>
  );
});

export default ToolsPage;
