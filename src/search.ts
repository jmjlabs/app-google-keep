import type { KeepNote, NoteQuery } from "./types";

const HASHTAG_REGEX = /(?:^|\s)#([a-zA-Z0-9][a-zA-Z0-9_-]{0,29})/g;

/**
 * Extracts normalized lowercase `#hashtag` labels embedded inside note title or body text.
 */
export function extractHashtags(text: string): string[] {
  const found = new Set<string>();
  let match: RegExpExecArray | null;
  HASHTAG_REGEX.lastIndex = 0;
  while ((match = HASHTAG_REGEX.exec(text)) !== null) {
    const tag = match[1]?.toLowerCase();
    if (tag) found.add(tag);
  }
  return Array.from(found);
}

export function normalizeLabels(explicit: ReadonlyArray<string>, autoFromText: ReadonlyArray<string>): string[] {
  const merged = new Set<string>();
  for (const raw of [...explicit, ...autoFromText]) {
    const cleaned = raw.trim().replace(/^#+/, "").toLowerCase();
    if (cleaned.length > 0 && cleaned.length <= 30) {
      merged.add(cleaned);
    }
  }
  return Array.from(merged).sort();
}

export function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .split(/[^a-z0-9_-]+/)
    .filter((tok) => tok.length > 0);
}

/**
 * Inverted-index & multi-facet query engine supporting prefix token matching across
 * title, body, checklist items, and labels, partitioned into `pinned` and `others`.
 */
export class NoteSearchIndex {
  private readonly tokenToIds = new Map<string, Set<string>>();

  public rebuild(notes: ReadonlyArray<KeepNote>): void {
    this.tokenToIds.clear();
    for (const note of notes) {
      const checklistText = note.checklist.map((i) => i.text).join(" ");
      const labelText = note.labels.join(" ");
      const tokens = tokenize(`${note.title} ${note.body} ${checklistText} ${labelText}`);
      for (const tok of tokens) {
        let bucket = this.tokenToIds.get(tok);
        if (!bucket) {
          bucket = new Set<string>();
          this.tokenToIds.set(tok, bucket);
        }
        bucket.add(note.id);
      }
    }
  }

  public matchTokenIds(rawQuery: string): Set<string> | null {
    const queryTokens = tokenize(rawQuery);
    if (queryTokens.length === 0) return null;

    let intersection: Set<string> | null = null;

    for (const qTok of queryTokens) {
      const unionForToken = new Set<string>();
      for (const [indexedTok, ids] of this.tokenToIds.entries()) {
        if (indexedTok.startsWith(qTok) || indexedTok.includes(qTok)) {
          for (const id of ids) unionForToken.add(id);
        }
      }

      if (intersection === null) {
        intersection = unionForToken;
      } else {
        const next = new Set<string>();
        for (const id of intersection) {
          if (unionForToken.has(id)) next.add(id);
        }
        intersection = next;
      }

      if (intersection.size === 0) break;
    }

    return intersection ?? new Set<string>();
  }
}

export function filterAndPartitionNotes(
  notes: ReadonlyArray<KeepNote>,
  index: NoteSearchIndex,
  query: NoteQuery = {}
): { pinned: KeepNote[]; others: KeepNote[] } {
  const targetStatus = query.status ?? "active";
  const matchedIds = query.search ? index.matchTokenIds(query.search) : null;
  const labelFilter = query.label ? query.label.trim().toLowerCase() : null;
  const colorFilter = query.color ?? null;

  const filtered = notes.filter((n) => {
    if (query.onlyReminders) {
      if (n.status === "trashed" || n.reminderAt === null) return false;
    } else if (n.status !== targetStatus) {
      return false;
    }

    if (labelFilter && !n.labels.includes(labelFilter)) {
      return false;
    }
    if (colorFilter && n.color !== colorFilter) {
      return false;
    }
    if (matchedIds !== null && !matchedIds.has(n.id)) {
      return false;
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => b.updatedAt - a.updatedAt);

  if (targetStatus !== "active" && !query.onlyReminders) {
    return { pinned: [], others: sorted };
  }

  const pinned: KeepNote[] = [];
  const others: KeepNote[] = [];
  for (const n of sorted) {
    if (n.pinned && n.status === "active") {
      pinned.push(n);
    } else {
      others.push(n);
    }
  }
  return { pinned, others };
}
