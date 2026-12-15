export type NoteKind = "text" | "checklist";
export type NoteStatus = "active" | "archived" | "trashed";
export type NoteColor = "paper" | "sage" | "sand" | "clay" | "slate" | "mist";

export interface ChecklistItem {
  id: string;
  text: string;
  checked: boolean;
}

export interface KeepNote {
  id: string;
  kind: NoteKind;
  title: string;
  body: string;
  checklist: ChecklistItem[];
  labels: string[];
  color: NoteColor;
  pinned: boolean;
  status: NoteStatus;
  reminderAt: number | null;
  createdAt: number;
  updatedAt: number;
  trashedAt: number | null;
}

export interface CreateNoteInput {
  kind?: NoteKind;
  title?: string;
  body?: string;
  checklist?: Array<{ text: string; checked?: boolean }>;
  labels?: string[];
  color?: NoteColor;
  pinned?: boolean;
  reminderAt?: number | null;
}

export interface UpdateNotePatch {
  title?: string;
  body?: string;
  labels?: string[];
  color?: NoteColor;
  pinned?: boolean;
  reminderAt?: number | null;
}

export interface NoteQuery {
  status?: NoteStatus;
  search?: string;
  label?: string | null;
  color?: NoteColor | null;
  onlyReminders?: boolean;
}

export interface StorageBackend {
  load(): KeepNote[];
  save(notes: KeepNote[]): void;
}
