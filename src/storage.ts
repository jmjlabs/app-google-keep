import type { KeepNote, StorageBackend } from "./types";

export class MemoryKeepStorage implements StorageBackend {
  private data: KeepNote[] = [];

  constructor(initial: KeepNote[] = []) {
    this.data = structuredClone(initial);
  }

  public load(): KeepNote[] {
    return structuredClone(this.data);
  }

  public save(notes: KeepNote[]): void {
    this.data = structuredClone(notes);
  }
}

export class LocalKeepStorage implements StorageBackend {
  private readonly key: string;

  constructor(key = "jmjlabs.app-google-keep.notes.v1") {
    this.key = key;
  }

  public load(): KeepNote[] {
    try {
      if (typeof localStorage === "undefined") return [];
      const raw = localStorage.getItem(this.key);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as KeepNote[]) : [];
    } catch {
      return [];
    }
  }

  public save(notes: KeepNote[]): void {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(this.key, JSON.stringify(notes));
      }
    } catch {
      // Ignore quota / sandbox errors
    }
  }
}
