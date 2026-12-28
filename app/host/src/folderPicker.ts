import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

/** A file the user picked, with its bytes so it can be sent without a path. */
export interface PickedFile {
  name: string;
  mediaType: string;
  dataBase64: string;
  path?: string;
  size?: number;
  lastModified?: number;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(binary);
}

/** Read File objects (from a picker or a drop) into name + bytes. */
export async function readFiles(files: File[]): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  for (const file of files as Array<File & { path?: string }>) {
    try {
      const buffer = await file.arrayBuffer();
      out.push({
        name: file.name || "attachment",
        mediaType: file.type || "application/octet-stream",
        dataBase64: toBase64(buffer),
        path: typeof file.path === "string" ? file.path : undefined,
        size: file.size,
        lastModified: file.lastModified,
      });
    } catch {
      /* a file that cannot be read is skipped */
    }
  }
  return out;
}

/**
 * Folder picker. Prefers the Rust-side dialog command, then the JS plugin,
 * then a hidden `<input webkitdirectory>` fallback.
 */
export async function pickFolder(defaultPath?: string): Promise<string | null> {
  try {
    return await invoke<string | null>("pick_folder", { defaultPath: defaultPath ?? "" });
  } catch {
    /* fall through to the plugin */
  }
  try {
    const selected = await open({ directory: true, multiple: false, defaultPath });
    if (typeof selected === "string" && selected.trim()) return selected;
    return null;
  } catch {
    const result = await browserFolder();
    return typeof result === "string" ? result : null;
  }
}

/** Multi-file picker: a hidden input whose File objects we read as bytes. */
export async function pickFiles(): Promise<PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.style.display = "none";
    let settled = false;
    const done = (value: PickedFile[]) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    input.onchange = () => {
      void readFiles([...(input.files ?? [])]).then(done);
    };
    input.oncancel = () => done([]);
    setTimeout(() => done([]), 120_000);
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * Save a text file where the user chooses: the Rust-side save dialog writes the
 * bytes, so it works whether the app is served over HTTP or a Tauri protocol.
 */
export async function saveTextFile(name: string, contents: string): Promise<boolean> {
  try {
    // the native "Save as" picker first
    await invoke("save_file", { defaultPath: name, contents });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("cancelled")) return false;
    // no dialog available: write it straight to the Downloads folder
    await invoke("export_file", { name, contents });
    return true;
  }
}

function browserFolder(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.style.display = "none";
    input.setAttribute("webkitdirectory", "");
    let settled = false;
    const done = (value: string | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    input.onchange = () => {
      const file = (input.files?.[0] as (File & { path?: string }) | undefined)?.path;
      done(typeof file === "string" && file ? file : null);
    };
    input.oncancel = () => done(null);
    setTimeout(() => done(null), 120_000);
    document.body.appendChild(input);
    input.click();
  });
}
