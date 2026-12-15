import {
  NoteSearchIndex,
  extractHashtags,
  filterAndPartitionNotes,
  normalizeLabels,
} from "./search";
import { MemoryKeepStorage } from "./storage";
import type {
  ChecklistItem,
  CreateNoteInput,
  KeepNote,
  NoteColor,
  NoteQuery,
  StorageBackend,
  UpdateNotePatch,
} from "./types";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_UNDO_DEPTH = 25;

export class KeepWorkspace {
  private readonly storage: StorageBackend;
  private readonly index = new NoteSearchIndex();
  private notes: KeepNote[] = [];
  private undoStack: KeepNote[][] = [];
  private redoStack: KeepNote[][] = [];
  private idCounter = 1;

  constructor(storage: StorageBackend = new MemoryKeepStorage()) {
    this.storage = storage;
    this.notes = this.storage.load();
    this.index.rebuild(this.notes);
  }

  private nextId(prefix: string, nowMs: number): string {
    const seq = (this.idCounter++).toString(36);
    const rand = Math.random().toString(36).slice(2, 7);
    return `${prefix}_${nowMs.toString(36)}_${seq}${rand}`;
  }

  private recordSnapshot(): void {
    this.undoStack.push(structuredClone(this.notes));
    if (this.undoStack.length > MAX_UNDO_DEPTH) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  private commit(): void {
    this.index.rebuild(this.notes);
    this.storage.save(this.notes);
  }

  public createNote(input: CreateNoteInput, nowMs = Date.now()): KeepNote {
    const kind = input.kind ?? "text";
    const title = (input.title ?? "").trim();
    const body = kind === "text" ? (input.body ?? "") : "";
    const checklist: ChecklistItem[] =
      kind === "checklist"
        ? (input.checklist ?? [])
            .map((item) => ({
              id: this.nextId("chk", nowMs),
              text: item.text.trim(),
              checked: Boolean(item.checked),
            }))
            .filter((item) => item.text.length > 0)
        : [];

    if (!title && !body.trim() && checklist.length === 0) {
      throw new Error("Cannot create an empty note without title, body, or checklist items");
    }

    const autoTags = [
      ...extractHashtags(title),
      ...extractHashtags(body),
      ...checklist.flatMap((c) => extractHashtags(c.text)),
    ];
    const labels = normalizeLabels(input.labels ?? [], autoTags);

    this.recordSnapshot();
    const note: KeepNote = {
      id: this.nextId("note", nowMs),
      kind,
      title,
      body,
      checklist,
      labels,
      color: input.color ?? "paper",
      pinned: Boolean(input.pinned),
      status: "active",
      reminderAt: input.reminderAt ?? null,
      createdAt: nowMs,
      updatedAt: nowMs,
      trashedAt: null,
    };

    this.notes.unshift(note);
    this.commit();
    return structuredClone(note);
  }

  public updateNote(id: string, patch: UpdateNotePatch, nowMs = Date.now()): KeepNote {
    const note = this.notes.find((n) => n.id === id);
    if (!note) throw new Error(`Note '${id}' not found`);

    this.recordSnapshot();
    if (patch.title !== undefined) note.title = patch.title.trim();
    if (patch.body !== undefined && note.kind === "text") note.body = patch.body;
    if (patch.color !== undefined) note.color = patch.color;
    if (patch.pinned !== undefined) {
      note.pinned = patch.pinned;
      if (patch.pinned && note.status === "archived") {
        // Pinning an archived note restores it to the active board per Keep UX semantics
        note.status = "active";
      }
    }
    if (patch.reminderAt !== undefined) note.reminderAt = patch.reminderAt;

    const autoTags = [
      ...extractHashtags(note.title),
      ...extractHashtags(note.body),
      ...note.checklist.flatMap((c) => extractHashtags(c.text)),
    ];
    note.labels = normalizeLabels(patch.labels ?? note.labels, autoTags);
    note.updatedAt = nowMs;

    this.commit();
    return structuredClone(note);
  }

  /**
   * Bidirectional modality conversion:
   * - `text` -> `checklist`: splits non-empty lines into individual checklist items.
   * - `checklist` -> `text`: joins items into newline-delimited body text.
   */
  public toggleNoteKind(id: string, nowMs = Date.now()): KeepNote {
    const note = this.notes.find((n) => n.id === id);
    if (!note) throw new Error(`Note '${id}' not found`);

    this.recordSnapshot();
    if (note.kind === "text") {
      const lines = note.body
        .split(/\r?\n/)
        .map((l) => l.replace(/^\s*[-*\[\]xX]+\s*/, "").trim())
        .filter((l) => l.length > 0);
      note.kind = "checklist";
      note.checklist = lines.map((text) => ({
        id: this.nextId("chk", nowMs),
        text,
        checked: false,
      }));
      note.body = "";
    } else {
      note.kind = "text";
      note.body = note.checklist.map((item) => item.text).join("\n");
      note.checklist = [];
    }
    note.updatedAt = nowMs;
    this.commit();
    return structuredClone(note);
  }

  public addChecklistItem(noteId: string, text: string, nowMs = Date.now()): KeepNote {
    const note = this.notes.find((n) => n.id === noteId);
    if (!note || note.kind !== "checklist") {
      throw new Error(`Checklist note '${noteId}' not found`);
    }
    const clean = text.trim();
    if (!clean) return structuredClone(note);

    this.recordSnapshot();
    note.checklist.push({
      id: this.nextId("chk", nowMs),
      text: clean,
      checked: false,
    });
    note.labels = normalizeLabels(note.labels, extractHashtags(clean));
    note.updatedAt = nowMs;
    this.commit();
    return structuredClone(note);
  }

  public toggleChecklistItem(noteId: string, itemId: string, nowMs = Date.now()): KeepNote {
    const note = this.notes.find((n) => n.id === noteId);
    if (!note || note.kind !== "checklist") {
      throw new Error(`Checklist note '${noteId}' not found`);
    }
    const item = note.checklist.find((c) => c.id === itemId);
    if (!item) throw new Error(`Checklist item '${itemId}' not found`);

    this.recordSnapshot();
    item.checked = !item.checked;
    note.updatedAt = nowMs;
    this.commit();
    return structuredClone(note);
  }

  public removeChecklistItem(noteId: string, itemId: string, nowMs = Date.now()): KeepNote {
    const note = this.notes.find((n) => n.id === noteId);
    if (!note || note.kind !== "checklist") {
      throw new Error(`Checklist note '${noteId}' not found`);
    }
    this.recordSnapshot();
    note.checklist = note.checklist.filter((c) => c.id !== itemId);
    note.updatedAt = nowMs;
    this.commit();
    return structuredClone(note);
  }

  public archiveNote(id: string, nowMs = Date.now()): KeepNote {
    const note = this.notes.find((n) => n.id === id);
    if (!note) throw new Error(`Note '${id}' not found`);

    this.recordSnapshot();
    note.status = note.status === "archived" ? "active" : "archived";
    if (note.status === "archived") {
      note.pinned = false;
    }
    note.trashedAt = null;
    note.updatedAt = nowMs;
    this.commit();
    return structuredClone(note);
  }

  public trashNote(id: string, nowMs = Date.now()): KeepNote {
    const note = this.notes.find((n) => n.id === id);
    if (!note) throw new Error(`Note '${id}' not found`);

    this.recordSnapshot();
    note.status = "trashed";
    note.pinned = false;
    note.trashedAt = nowMs;
    note.updatedAt = nowMs;
    this.commit();
    return structuredClone(note);
  }

  public restoreNote(id: string, nowMs = Date.now()): KeepNote {
    const note = this.notes.find((n) => n.id === id);
    if (!note) throw new Error(`Note '${id}' not found`);

    this.recordSnapshot();
    note.status = "active";
    note.trashedAt = null;
    note.updatedAt = nowMs;
    this.commit();
    return structuredClone(note);
  }

  public deletePermanently(id: string): boolean {
    const idx = this.notes.findIndex((n) => n.id === id);
    if (idx === -1) return false;

    this.recordSnapshot();
    this.notes.splice(idx, 1);
    this.commit();
    return true;
  }

  public emptyTrash(): number {
    const trashedCount = this.notes.filter((n) => n.status === "trashed").length;
    if (trashedCount === 0) return 0;

    this.recordSnapshot();
    this.notes = this.notes.filter((n) => n.status !== "trashed");
    this.commit();
    return trashedCount;
  }

  public purgeExpiredTrash(nowMs = Date.now(), retentionMs = SEVEN_DAYS_MS): number {
    const before = this.notes.length;
    this.notes = this.notes.filter(
      (n) =>
        !(n.status === "trashed" && n.trashedAt !== null && nowMs - n.trashedAt >= retentionMs)
    );
    const removed = before - this.notes.length;
    if (removed > 0) this.commit();
    return removed;
  }

  public duplicateNote(id: string, nowMs = Date.now()): KeepNote {
    const src = this.notes.find((n) => n.id === id);
    if (!src) throw new Error(`Note '${id}' not found`);

    return this.createNote(
      {
        kind: src.kind,
        title: src.title ? `${src.title} (Copy)` : "",
        body: src.body,
        checklist: src.checklist.map((c) => ({ text: c.text, checked: c.checked })),
        labels: [...src.labels],
        color: src.color,
        pinned: src.pinned,
        reminderAt: src.reminderAt,
      },
      nowMs
    );
  }

  public setColor(id: string, color: NoteColor, nowMs = Date.now()): KeepNote {
    return this.updateNote(id, { color }, nowMs);
  }

  public undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(structuredClone(this.notes));
    this.notes = prev;
    this.commit();
    return true;
  }

  public redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(structuredClone(this.notes));
    this.notes = next;
    this.commit();
    return true;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public query(q: NoteQuery = {}): { pinned: KeepNote[]; others: KeepNote[] } {
    return filterAndPartitionNotes(this.notes, this.index, q);
  }

  public getNote(id: string): KeepNote | null {
    const n = this.notes.find((item) => item.id === id);
    return n ? structuredClone(n) : null;
  }

  public listAllLabels(): Array<{ label: string; count: number }> {
    const counts = new Map<string, number>();
    for (const n of this.notes) {
      if (n.status === "trashed") continue;
      for (const lbl of n.labels) {
        counts.set(lbl, (counts.get(lbl) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  public exportJson(): string {
    return JSON.stringify({ version: 1, exportedAt: Date.now(), notes: this.notes }, null, 2);
  }

  public importJson(rawJson: string): number {
    const parsed = JSON.parse(rawJson) as { notes?: unknown };
    if (!parsed || !Array.isArray(parsed.notes)) {
      throw new Error("Invalid backup payload: missing notes array");
    }
    this.recordSnapshot();
    const existingIds = new Set(this.notes.map((n) => n.id));
    let imported = 0;
    for (const item of parsed.notes as KeepNote[]) {
      if (item && typeof item.id === "string" && !existingIds.has(item.id)) {
        this.notes.push(structuredClone(item));
        existingIds.add(item.id);
        imported += 1;
      }
    }
    this.commit();
    return imported;
  }
}
