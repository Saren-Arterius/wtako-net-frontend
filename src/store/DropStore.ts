import { makeAutoObservable, runInAction } from "mobx";

export const DROP_BASE_URL = "https://drop.wtako.net";

const MiB = 1024 * 1024;
const CHUNK_SIZE = 16 * MiB; // must match the backend
export const MAX_FILE = 512 * MiB;
const PARALLEL_FILES = 3;
const MAX_THUMBNAIL = 10 * MiB; // same cutoff the old Dropzone page used
const CHUNK_RETRIES = 3;

export type DropItem = {
  id: string;
  file: File;
  preview?: string; // object URL for image thumbnails
  progress: number; // 0..1
  status: "queued" | "uploading" | "done" | "error";
  url?: string;
  deleteUrl?: string;
  error?: string;
};

// XHR rather than fetch: fetch can't report upload progress.
function post(path: string, form: FormData, onProgress?: (loaded: number) => void) {
  return new Promise<Record<string, string>>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", DROP_BASE_URL + path);
    xhr.responseType = "json";
    if (onProgress) xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve(xhr.response ?? {})
        : reject(new Error(xhr.response?.error ?? `HTTP ${xhr.status}`));
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.send(form);
  });
}

class DropStore {
  items: DropItem[] = [];
  private active = 0;

  constructor() {
    makeAutoObservable(this);
  }

  add(files: Iterable<File>) {
    for (const file of files) {
      const tooBig = file.size > MAX_FILE;
      const empty = file.size === 0;
      this.items.push({
        id: crypto.randomUUID(),
        file,
        preview: file.type.startsWith("image/") && file.size <= MAX_THUMBNAIL ? URL.createObjectURL(file) : undefined,
        progress: 0,
        status: tooBig || empty ? "error" : "queued",
        error: tooBig ? "File is larger than 512 MB" : empty ? "File is empty" : undefined,
      });
    }
    this.pump();
  }

  private pump() {
    for (const item of this.items) {
      if (this.active >= PARALLEL_FILES) return;
      if (item.status !== "queued") continue;
      this.active++;
      item.status = "uploading";
      this.upload(item).finally(() =>
        runInAction(() => {
          this.active--;
          this.pump();
        })
      );
    }
  }

  // Same protocol the old Dropzone page spoke: dz* chunk fields, then /upload to finish.
  private async upload(item: DropItem) {
    const { file } = item;
    const dzuuid = crypto.randomUUID();
    const count = Math.ceil(file.size / CHUNK_SIZE);
    try {
      for (let i = 0; i < count; i++) {
        const form = new FormData();
        form.set("dzuuid", dzuuid);
        form.set("dzchunkindex", String(i));
        form.set("dztotalfilesize", String(file.size));
        form.set("dztotalchunkcount", String(count));
        form.set("file", file.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE), file.name);
        for (let attempt = 1; ; attempt++) {
          try {
            await post("/chunked-upload", form, (loaded) =>
              runInAction(() => (item.progress = Math.min(1, (i * CHUNK_SIZE + loaded) / file.size)))
            );
            break;
          } catch (e) {
            if (attempt >= CHUNK_RETRIES) throw e;
          }
        }
      }
      const form = new FormData();
      form.set("dzuuid", dzuuid);
      const res = await post("/upload", form);
      runInAction(() => {
        item.progress = 1;
        item.status = "done";
        item.url = DROP_BASE_URL + res.url;
        item.deleteUrl = res.delete && DROP_BASE_URL + res.delete;
      });
    } catch (e) {
      runInAction(() => {
        item.status = "error";
        item.error = e instanceof Error ? e.message : String(e);
      });
    }
  }
}

export const dropStore = new DropStore();
