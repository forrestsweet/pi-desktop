import {
  ExecutionError,
  FileError,
  err,
  ok,
  type ExecutionEnv,
  type FileInfo,
  type Result,
} from "@earendil-works/pi-agent-core";
import { i18n } from "@pi-desktop/desktop-ui/i18n";

const DATABASE_NAME = "pi-web";
const DATABASE_VERSION = 2;
const SESSION_STORE = "sessions";
const WORKSPACE_STORE = "workspace";
const WORKSPACE_KEY = "current";

type PermissionStateLike = "denied" | "granted" | "prompt";
type PermissionCapableHandle = FileSystemDirectoryHandle & {
  queryPermission(options?: { mode: "read" | "readwrite" }): Promise<PermissionStateLike>;
  requestPermission(options?: { mode: "read" | "readwrite" }): Promise<PermissionStateLike>;
};

declare global {
  interface Window {
    showDirectoryPicker?: (options?: {
      id?: string;
      mode?: "read" | "readwrite";
      startIn?: FileSystemHandle | string;
    }) => Promise<FileSystemDirectoryHandle>;
  }
}

const openDatabase = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SESSION_STORE)) {
        database.createObjectStore(SESSION_STORE, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(WORKSPACE_STORE)) {
        database.createObjectStore(WORKSPACE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
  });

const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });

const normalizePath = (value: string): string => {
  const normalized = value.replaceAll("\\", "/").replace(/^\/+/, "");
  const parts: string[] = [];
  for (const part of normalized.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) throw new FileError("permission_denied", i18n.t("web.errors.pathEscape"), value);
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return `/${parts.join("/")}`;
};

const segmentsOf = (path: string) => normalizePath(path).slice(1).split("/").filter(Boolean);

const fileError = (reason: unknown, path?: string): FileError => {
  if (reason instanceof FileError) return reason;
  if (reason instanceof DOMException) {
    if (reason.name === "NotFoundError") return new FileError("not_found", reason.message, path, reason);
    if (reason.name === "NotAllowedError" || reason.name === "SecurityError") {
      return new FileError("permission_denied", reason.message, path, reason);
    }
    if (reason.name === "TypeMismatchError") return new FileError("invalid", reason.message, path, reason);
    if (reason.name === "AbortError") return new FileError("aborted", reason.message, path, reason);
  }
  const cause = reason instanceof Error ? reason : new Error(String(reason));
  return new FileError("unknown", cause.message, path, cause);
};

const isAborted = (signal?: AbortSignal) => signal?.aborted === true;

export class BrowserWorkspace implements ExecutionEnv {
  cwd = "/";
  private handle: FileSystemDirectoryHandle | null = null;
  private readonly listeners = new Set<() => void>();
  readonly ready: Promise<void>;

  constructor() {
    this.ready = this.restore();
  }

  get name(): string | null {
    return this.handle?.name ?? null;
  }

  get selected(): boolean {
    return this.handle !== null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private async restore(): Promise<void> {
    const database = await openDatabase();
    try {
      this.handle = (await requestResult(
        database.transaction(WORKSPACE_STORE, "readonly").objectStore(WORKSPACE_STORE).get(WORKSPACE_KEY),
      ) as FileSystemDirectoryHandle | undefined) ?? null;
    } finally {
      database.close();
    }
    this.notify();
  }

  async choose(): Promise<void> {
    if (!window.showDirectoryPicker) {
      throw new Error(i18n.t("web.errors.directoryUnsupported"));
    }
    const handle = await window.showDirectoryPicker({ id: "pi-web-folder", mode: "readwrite" });
    this.handle = handle;
    const database = await openDatabase();
    try {
      await requestResult(
        database.transaction(WORKSPACE_STORE, "readwrite").objectStore(WORKSPACE_STORE).put(handle, WORKSPACE_KEY),
      );
    } finally {
      database.close();
    }
    this.notify();
  }

  async clear(): Promise<void> {
    this.handle = null;
    const database = await openDatabase();
    try {
      await requestResult(
        database
          .transaction(WORKSPACE_STORE, "readwrite")
          .objectStore(WORKSPACE_STORE)
          .delete(WORKSPACE_KEY),
      );
    } finally {
      database.close();
    }
    this.notify();
  }

  async ensurePermission(write = false): Promise<void> {
    await this.ready;
    if (!this.handle) throw new FileError("not_found", i18n.t("web.errors.projectRequired"), "/");
    const capable = this.handle as PermissionCapableHandle;
    if (typeof capable.queryPermission !== "function") return;
    const options = { mode: write ? "readwrite" as const : "read" as const };
    const current = await capable.queryPermission(options);
    if (current === "granted") return;
    if (await capable.requestPermission(options) !== "granted") {
      throw new FileError("permission_denied", i18n.t("web.errors.projectPermission"), "/");
    }
  }

  private async root(write = false): Promise<FileSystemDirectoryHandle> {
    await this.ensurePermission(write);
    return this.handle!;
  }

  private async directory(path: string, create = false): Promise<FileSystemDirectoryHandle> {
    let directory = await this.root(create);
    for (const segment of segmentsOf(path)) {
      directory = await directory.getDirectoryHandle(segment, { create });
    }
    return directory;
  }

  private async parent(path: string, create = false): Promise<{
    directory: FileSystemDirectoryHandle;
    name: string;
  }> {
    const segments = segmentsOf(path);
    const name = segments.pop();
    if (!name) throw new FileError("is_directory", i18n.t("web.errors.filePathRequired"), path);
    return { directory: await this.directory(`/${segments.join("/")}`, create), name };
  }

  private async resolveHandle(path: string): Promise<FileSystemHandle> {
    const normalized = normalizePath(path);
    if (normalized === "/") return this.root();
    const { directory, name } = await this.parent(normalized);
    try {
      return await directory.getFileHandle(name);
    } catch (reason) {
      if (!(reason instanceof DOMException) || reason.name !== "TypeMismatchError") {
        if (!(reason instanceof DOMException) || reason.name !== "NotFoundError") throw reason;
      }
      return directory.getDirectoryHandle(name);
    }
  }

  async absolutePath(path: string, abortSignal?: AbortSignal): Promise<Result<string, FileError>> {
    if (isAborted(abortSignal)) return err(new FileError("aborted", "Operation aborted", path));
    try { return ok(normalizePath(path)); } catch (reason) { return err(fileError(reason, path)); }
  }

  async joinPath(parts: string[], abortSignal?: AbortSignal): Promise<Result<string, FileError>> {
    return this.absolutePath(parts.join("/"), abortSignal);
  }

  async readTextFile(path: string, abortSignal?: AbortSignal): Promise<Result<string, FileError>> {
    const result = await this.readBinaryFile(path, abortSignal);
    return result.ok ? ok(new TextDecoder().decode(result.value)) : result;
  }

  async readTextLines(path: string, options?: { maxLines?: number; abortSignal?: AbortSignal }): Promise<Result<string[], FileError>> {
    const result = await this.readTextFile(path, options?.abortSignal);
    return result.ok ? ok(result.value.split("\n").slice(0, options?.maxLines)) : result;
  }

  async readBinaryFile(path: string, abortSignal?: AbortSignal): Promise<Result<Uint8Array, FileError>> {
    if (isAborted(abortSignal)) return err(new FileError("aborted", "Operation aborted", path));
    try {
      const { directory, name } = await this.parent(path);
      const file = await (await directory.getFileHandle(name)).getFile();
      return ok(new Uint8Array(await file.arrayBuffer()));
    } catch (reason) { return err(fileError(reason, path)); }
  }

  async writeFile(path: string, content: string | Uint8Array, abortSignal?: AbortSignal): Promise<Result<void, FileError>> {
    if (isAborted(abortSignal)) return err(new FileError("aborted", "Operation aborted", path));
    try {
      const { directory, name } = await this.parent(path, true);
      const writable = await (await directory.getFileHandle(name, { create: true })).createWritable();
      await writable.write(
        typeof content === "string"
          ? content
          : content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) as ArrayBuffer,
      );
      await writable.close();
      return ok(undefined);
    } catch (reason) { return err(fileError(reason, path)); }
  }

  async appendFile(path: string, content: string | Uint8Array, abortSignal?: AbortSignal): Promise<Result<void, FileError>> {
    const previous = await this.readBinaryFile(path, abortSignal);
    if (!previous.ok && previous.error.code !== "not_found") return previous;
    const next = typeof content === "string" ? new TextEncoder().encode(content) : content;
    const existing = previous.ok ? previous.value : new Uint8Array();
    const merged = new Uint8Array(existing.length + next.length);
    merged.set(existing);
    merged.set(next, existing.length);
    return this.writeFile(path, merged, abortSignal);
  }

  async renameFile(sourcePath: string, destinationPath: string, abortSignal?: AbortSignal): Promise<Result<void, FileError>> {
    const source = await this.readBinaryFile(sourcePath, abortSignal);
    if (!source.ok) return source;
    const written = await this.writeFile(destinationPath, source.value, abortSignal);
    if (!written.ok) return written;
    return this.remove(sourcePath, { abortSignal });
  }

  async fileInfo(path: string, abortSignal?: AbortSignal): Promise<Result<FileInfo, FileError>> {
    if (isAborted(abortSignal)) return err(new FileError("aborted", "Operation aborted", path));
    try {
      const normalized = normalizePath(path);
      const handle = await this.resolveHandle(normalized);
      if (handle.kind === "directory") {
        return ok({ kind: "directory", mtimeMs: 0, name: handle.name || "/", path: normalized, size: 0 });
      }
      const file = await (handle as FileSystemFileHandle).getFile();
      return ok({ kind: "file", mtimeMs: file.lastModified, name: file.name, path: normalized, size: file.size });
    } catch (reason) { return err(fileError(reason, path)); }
  }

  async listDir(path: string, abortSignal?: AbortSignal): Promise<Result<FileInfo[], FileError>> {
    if (isAborted(abortSignal)) return err(new FileError("aborted", "Operation aborted", path));
    try {
      const normalized = normalizePath(path);
      const directory = await this.directory(normalized);
      const entries: FileInfo[] = [];
      for await (const [name, handle] of directory.entries()) {
        if (isAborted(abortSignal)) return err(new FileError("aborted", "Operation aborted", path));
        const childPath = normalizePath(`${normalized}/${name}`);
        if (handle.kind === "directory") {
          entries.push({ kind: "directory", mtimeMs: 0, name, path: childPath, size: 0 });
        } else {
          const file = await (handle as FileSystemFileHandle).getFile();
          entries.push({ kind: "file", mtimeMs: file.lastModified, name, path: childPath, size: file.size });
        }
      }
      return ok(entries.sort((left, right) => left.name.localeCompare(right.name)));
    } catch (reason) { return err(fileError(reason, path)); }
  }

  async canonicalPath(path: string, abortSignal?: AbortSignal): Promise<Result<string, FileError>> {
    const absolute = await this.absolutePath(path, abortSignal);
    if (!absolute.ok) return absolute;
    const exists = await this.exists(absolute.value, abortSignal);
    return exists.ok && exists.value
      ? absolute
      : exists.ok
        ? err(new FileError("not_found", i18n.t("web.errors.pathNotFound"), path))
        : exists;
  }

  async exists(path: string, abortSignal?: AbortSignal): Promise<Result<boolean, FileError>> {
    const info = await this.fileInfo(path, abortSignal);
    return info.ok ? ok(true) : info.error.code === "not_found" ? ok(false) : info;
  }

  async createDir(path: string, options?: { recursive?: boolean; abortSignal?: AbortSignal }): Promise<Result<void, FileError>> {
    if (isAborted(options?.abortSignal)) return err(new FileError("aborted", "Operation aborted", path));
    try {
      if (options?.recursive === false) {
        const { directory, name } = await this.parent(path);
        await directory.getDirectoryHandle(name, { create: true });
      } else {
        await this.directory(path, true);
      }
      return ok(undefined);
    } catch (reason) { return err(fileError(reason, path)); }
  }

  async remove(path: string, options?: { recursive?: boolean; force?: boolean; abortSignal?: AbortSignal }): Promise<Result<void, FileError>> {
    if (isAborted(options?.abortSignal)) return err(new FileError("aborted", "Operation aborted", path));
    try {
      const { directory, name } = await this.parent(path);
      await directory.removeEntry(name, { recursive: options?.recursive ?? false });
      return ok(undefined);
    } catch (reason) {
      const failure = fileError(reason, path);
      return options?.force && failure.code === "not_found" ? ok(undefined) : err(failure);
    }
  }

  async createTempDir(): Promise<Result<string, FileError>> {
    return err(new FileError("not_supported", i18n.t("web.errors.temporaryDirectoryUnsupported")));
  }

  async createTempFile(): Promise<Result<string, FileError>> {
    return err(new FileError("not_supported", i18n.t("web.errors.temporaryFileUnsupported")));
  }

  async exec(): Promise<Result<{ stdout: string; stderr: string; exitCode: number }, ExecutionError>> {
    return err(new ExecutionError("shell_unavailable", i18n.t("web.errors.shellUnavailable")));
  }

  async cleanup(): Promise<void> {}

  async walk(options?: { limit?: number; path?: string }): Promise<FileInfo[]> {
    const limit = options?.limit ?? 2_000;
    const result: FileInfo[] = [];
    const visit = async (path: string): Promise<void> => {
      if (result.length >= limit) return;
      const entries = await this.listDir(path);
      if (!entries.ok) return;
      for (const entry of entries.value) {
        if (result.length >= limit) return;
        result.push(entry);
        if (entry.kind === "directory" && entry.name !== ".git" && entry.name !== "node_modules") {
          await visit(entry.path);
        }
      }
    };
    await visit(options?.path ?? "/");
    return result;
  }
}
