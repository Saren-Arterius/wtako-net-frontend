"use client";

// Tile grid modelled on the old drop.wtako.net (Dropzone 5 default previews).

import { Layout } from "@/components/Layout";
import { store } from "@/store/store";
import { dropStore, DropItem } from "@/store/DropStore";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ModalShell, ModalImage } from "@/components/modals/ModalShell";

const fmtSize = (n: number) =>
  n < 1024 ? `${n} b` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

// Copies text; where the clipboard API is unavailable, fall back to the old page's prompt.
const useCopy = (text: string) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1000);
    } catch {
      window.prompt(store.t("Copy to clipboard"), text);
    }
  };
  return [copied, copy] as const;
};

const CopyLine = observer(({ text, danger }: { text: string; danger?: boolean }) => {
  const [copied, copy] = useCopy(text);
  return (
    <button
      type="button"
      title={text}
      onClick={(e) => {
        e.stopPropagation(); // copy only, don't open the details dialog
        copy();
      }}
      className={`w-full truncate px-1 rounded-[3px] border border-transparent text-[12px] leading-[18px] transition-colors cursor-pointer ${
        danger
          ? "bg-[rgba(255,200,200,0.4)] hover:bg-[rgba(255,200,200,0.8)] hover:border-[rgba(200,160,160,0.8)]"
          : "bg-white/40 hover:bg-white/80 hover:border-[rgba(200,200,200,0.8)]"
      }`}
    >
      {copied ? store.t("Copied") : text}
    </button>
  );
});

// 54px centered mark like Dropzone's; dark disc so it reads on light tiles and thumbnails
const Mark = ({ ok }: { ok: boolean }) => (
  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
    <svg
      viewBox="0 0 54 54"
      aria-label={ok ? "Uploaded" : "Failed"}
      className={`w-[54px] h-[54px] drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)] ${
        ok
          ? "opacity-0 animate-[drop-mark-pass_3s_cubic-bezier(0.77,0,0.175,1)]"
          : "animate-[drop-mark-in_3s_cubic-bezier(0.77,0,0.175,1)]"
      }`}
    >
      <circle cx="27" cy="27" r="25" fill={ok ? "rgba(0,0,0,0.55)" : "rgba(190,38,38,0.85)"} stroke="white" strokeWidth="2" />
      <path
        d={ok ? "M16 28l7 7 15-16" : "M19 19l16 16M35 19L19 35"}
        fill="none"
        stroke="white"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </div>
);

const Tile = observer(({ item, onOpen }: { item: DropItem; onOpen: () => void }) => {
  const busy = item.status === "queued" || item.status === "uploading";
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={item.file.name}
      onClick={(e) => {
        e.stopPropagation(); // clicks on a tile must not open the file picker
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          e.stopPropagation();
          onOpen();
        }
      }}
      className="group relative w-[120px] h-[120px] rounded-[20px] overflow-hidden bg-linear-to-b from-[#eee] to-[#ddd] text-[#222] shadow-[0_2px_5px_0_rgba(0,0,0,0.16),0_2px_10px_0_rgba(0,0,0,0.12)] outline-none focus-visible:ring-2 focus-visible:ring-highlight cursor-pointer"
    >
      {item.preview && (
        // eslint-disable-next-line @next/next/no-img-element -- local object URL, nothing to optimize
        <img
          src={item.preview}
          alt={item.file.name}
          className="absolute inset-0 w-full h-full object-cover transition-[filter,transform] duration-200 group-hover:blur-[8px] group-hover:scale-105 group-focus-within:blur-[8px] group-focus-within:scale-105"
        />
      )}

      {/* details: always visible on plain files, on hover/tap over thumbnails */}
      <div
        className={`absolute inset-0 flex flex-col items-center justify-center gap-1 px-2 transition-opacity duration-200 ${
          item.preview ? "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" : ""
        }`}
      >
        <span className="px-[0.4em] rounded-[3px] bg-white/40 text-[15px] font-medium">{fmtSize(item.file.size)}</span>
        {item.status === "done" && item.url ? (
          <>
            <CopyLine text={item.url} />
            {item.deleteUrl ? (
              <CopyLine text={item.deleteUrl} danger />
            ) : (
              <span className="text-[11px] leading-tight text-center">{store.t("Already uploaded")}</span>
            )}
          </>
        ) : (
          <span title={item.file.name} className="w-full truncate px-1 rounded-[3px] bg-white/40 text-[12px] leading-[18px] text-center">
            {item.file.name}
          </span>
        )}
      </div>

      {busy && (
        <div className="absolute left-1/2 bottom-3 -translate-x-1/2 w-20 h-4 rounded-lg bg-white/90 overflow-hidden">
          <div
            className="h-full bg-linear-to-b from-[#666] to-[#444] transition-[width] duration-300"
            style={{ width: `${item.progress * 100}%` }}
          />
        </div>
      )}

      {item.status === "done" && <Mark ok />}
      {item.status === "error" && <Mark ok={false} />}

      {item.status === "error" && (
        <div className="absolute inset-x-0 bottom-0 bg-linear-to-b from-[#be2626] to-[#a92222] px-2 py-1 text-[11px] leading-tight text-white text-center">
          {store.t(item.error ?? "Upload failed")}
        </div>
      )}
    </div>
  );
});

const DetailRow = observer(({ label, text, danger }: { label: string; text: string; danger?: boolean }) => {
  const [copied, copy] = useCopy(text);
  return (
    <div className="space-y-1">
      <p className="text-xs text-subtitle/50">{store.t(label)}</p>
      <div className="flex items-stretch gap-2">
        <a
          href={text}
          target="_blank"
          rel="noreferrer"
          className={`flex-1 min-w-0 px-3 py-2 rounded-lg bg-white/5 border text-sm break-all hover:underline ${
            danger ? "border-red-400/30 text-red-200" : "border-white/10 text-highlight"
          }`}
        >
          {text}
        </a>
        <button
          type="button"
          onClick={copy}
          className="px-4 w-24 bg-white/10 text-subtitle rounded-lg hover:bg-white/20 transition-colors shrink-0 cursor-pointer"
        >
          {copied ? store.t("Copied") : store.t("Copy")}
        </button>
      </div>
    </div>
  );
});

// Live view of one upload: progress keeps updating while it's open.
const DetailDialog = observer(({ item, isClosing, onClose }: { item: DropItem; isClosing: boolean; onClose: () => void }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const status =
    item.status === "done"
      ? store.t("Uploaded")
      : item.status === "error"
        ? store.t(item.error ?? "Upload failed")
        : item.status === "queued"
          ? store.t("Queued")
          : `${store.t("Uploading")} ${Math.floor(item.progress * 100)}%`;

  return (
    <ModalShell isClosing={isClosing} onClose={onClose} panelClassName="max-w-2xl">
      <div className="p-6 space-y-4">
        {item.preview && <ModalImage src={item.preview} alt={item.file.name} />}
        <div>
          <p className="text-xl text-highlight font-light break-all">{item.file.name}</p>
          <p className="text-sm text-subtitle/60 mt-1">
            {fmtSize(item.file.size)}
            {item.file.type && ` · ${item.file.type}`}
            {" · "}
            <span className={item.status === "error" ? "text-red-300" : item.status === "done" ? "text-green-300" : ""}>
              {status}
            </span>
          </p>
        </div>
        {(item.status === "uploading" || item.status === "queued") && (
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full bg-highlight transition-[width] duration-300" style={{ width: `${item.progress * 100}%` }} />
          </div>
        )}
        {item.url && <DetailRow label="URL" text={item.url} />}
        {item.deleteUrl ? (
          <>
            <DetailRow label="Delete link" text={item.deleteUrl} danger />
            <p className="text-xs text-yellow-200/70">
              {store.t("Opening the delete link removes the file. It is shown only once: save it before leaving this page.")}
            </p>
          </>
        ) : (
          item.status === "done" && <p className="text-xs text-subtitle/50">{store.t("File was already uploaded before, no delete link")}</p>
        )}
      </div>
    </ModalShell>
  );
});

const DELETE_RESULTS: Record<string, { ok: boolean; msg: string }> = {
  ok: { ok: true, msg: "File deleted" },
  failed: { ok: false, msg: "Failed to remove file, but the link no longer works" },
  notfound: { ok: false, msg: "File not found, it may already be deleted" },
  mismatch: { ok: false, msg: "Invalid delete link" },
};

// Banner for the result of a delete link, which the backend redirects here as ?deleted=<code>
const DeleteBanner = observer(() => {
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("deleted");
    if (!code) return;
    setResult(DELETE_RESULTS[code] ?? null);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  if (!result) return null;
  return (
    <div
      role={result.ok ? "status" : "alert"}
      className={`flex items-center gap-3 rounded-xl border px-4 py-3 backdrop-blur-md ${
        result.ok ? "border-green-400/30 bg-green-400/10 text-green-200" : "border-red-400/30 bg-red-400/10 text-red-200"
      }`}
    >
      <svg viewBox="0 0 24 24" className="w-6 h-6 shrink-0 fill-current" aria-hidden="true">
        <path
          d={
            result.ok
              ? "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"
              : "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"
          }
        />
      </svg>
      <span className="flex-1">{store.t(result.msg)}</span>
      <button type="button" aria-label={store.t("Close")} onClick={() => setResult(null)} className="cursor-pointer opacity-70 hover:opacity-100">
        <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
          <path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
        </svg>
      </button>
    </div>
  );
});

const DropPage = observer(() => {
  const [dragOver, setDragOver] = useState(false);
  const [viewItem, setViewItem] = useState<DropItem | null>(null);
  const [closing, setClosing] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const closeDialog = () => {
    setClosing(true);
    setTimeout(() => {
      setViewItem(null);
      setClosing(false);
    }, 200);
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (e.clipboardData?.files.length) dropStore.add(e.clipboardData.files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  const hasItems = dropStore.items.length > 0;
  const hasLinks = dropStore.items.some((i) => i.deleteUrl);

  return (
    <Layout>
      <div className="space-y-8">
        <DeleteBanner />
        <div>
          <h1 className="text-3xl text-highlight font-light">{store.t("Public dropzone")}</h1>
          <p className="text-subtitle mt-1">{store.t("Public file drop. Max 512 MB per file. Use at own risk.")}</p>
        </div>

        <div className="bg-white/4 rounded-none sm:rounded-xl backdrop-blur-md p-6 -mx-6 sm:mx-0 border border-white/10 space-y-4">
          <div
            role="button"
            tabIndex={0}
            aria-label={store.t("Click, drag or paste (Ctrl+V) files to upload")}
            onClick={() => input.current?.click()}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                input.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={(e) => {
              // moving over a tile fires dragleave on the container too
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              dropStore.add(e.dataTransfer.files);
            }}
            className={`min-h-[30em] p-5 rounded-lg border-2 border-dashed cursor-pointer transition-colors outline-none focus-visible:border-highlight/60 ${
              dragOver ? "border-highlight/60 bg-white/10" : "border-white/20 bg-white/5 hover:border-highlight/50"
            } ${hasItems ? "flex flex-wrap content-start gap-8" : "flex flex-col items-center justify-center gap-4"}`}
          >
            <input
              ref={input}
              type="file"
              multiple
              onChange={(e) => {
                if (e.target.files) dropStore.add(e.target.files);
                e.target.value = ""; // so re-picking the same file still fires change
              }}
              className="hidden"
            />
            {hasItems ? (
              dropStore.items.map((item) => <Tile key={item.id} item={item} onOpen={() => setViewItem(item)} />)
            ) : (
              <>
                <svg viewBox="0 0 24 24" className="w-32 h-32 fill-subtitle/30" aria-hidden="true">
                  {/* material icon "present_to_all", as on the old page */}
                  <path d="M21 3H3c-1.11 0-2 .89-2 2v14c0 1.11.89 2 2 2h18c1.11 0 2-.89 2-2V5c0-1.11-.89-2-2-2zm0 16.02H3V4.98h18v14.04zM10 12H8l4-4 4 4h-2v4h-4v-4z" />
                </svg>
                <span className="text-xl font-light text-subtitle/60 text-center px-4">
                  {store.t("Click, drag or paste (Ctrl+V) files to upload")}
                </span>
              </>
            )}
          </div>

          {hasLinks && (
            <p className="text-xs text-yellow-200/70">
              {store.t("Click a link to copy it, or a tile for details. The red one is the delete link, shown only once: save it before leaving this page.")}
            </p>
          )}
        </div>

        {/* Disclaimer, as on roast-me */}
        <div className="text-subtitle/40 text-xs text-center space-y-1 pt-12">
          <p className="text-subtitle/60 text-sm mb-1">{store.t("Disclaimer")}</p>
          <p>{store.t("Do not upload illegal content, malware, or files you have no right to share. Uploaders are solely responsible for what they upload. The uploader's IP address and upload time are recorded for abuse handling.")}</p>
          <p>{store.t("Files are user-generated content and do not represent the views of this site or its author. Anyone with the link can download a file; it stays until deleted with its delete link or taken down.")}</p>
          <p>{store.t("To report abuse or request a takedown of content that infringes your rights, email saren@wtako.net with the file link.")}</p>
        </div>
      </div>

      {viewItem &&
        createPortal(<DetailDialog item={viewItem} isClosing={closing} onClose={closeDialog} />, document.body)}
    </Layout>
  );
});

export default DropPage;
