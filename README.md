# app-google-keep

Fast-capture card and checklist workspace engine built with strict TypeScript and Bun, featuring dual `text` / `checklist` modalities, an in-memory inverted prefix search index, inline `#hashtag` label extraction, pin/archive/trash lifecycles with 7-day retention purging, matte editorial color swatches, and reversible Undo/Redo state snapshots.

Live Demo: `https://jmjlabs.github.io/app-google-keep/`

---

## System Intention & Functional Specification

The engineering goal of `app-google-keep` is to build a zero-dependency personal capture and organization engine optimized for sub-millisecond filtering, keyboard-driven ergonomics, and deterministic state persistence:

1. **Dual Capture Modalities (`text` & `checklist`):** Supports rapid creation of freeform notes or interactive checklists (item check/uncheck with automatic active-above-completed visual grouping) and lossless bidirectional conversion between newline-delimited text and checklist items.
2. **Pinning, Matte Color Tints & 3-Stage Lifecycle (`active`, `archived`, `trashed`):** Partitions active boards into `PINNED` and `OTHERS` masonry grids, unpins automatically upon archiving, restores archived cards upon re-pinning, and enforces soft-trash isolation with restore, manual empty, and 7-day expiration reaping.
3. **Automatic `#hashtag` Label Extraction & Multi-Facet Filtering:** Parses inline `#tags` across titles, bodies, and checklist entries into normalized label taxonomies, enabling instant filtering by label, lifecycle view, reminder status, or matte color swatch.
4. **Inverted-Index Instant Prefix Search:** Maintains a live token-to-note-ID inverted index across all textual fields so multi-word prefix queries intersect in $O(T)$ set operations without rescanning serialized storage.
5. **Bounded Undo/Redo History & Portable JSON Backup:** Captures structural clones prior to every mutation (`Ctrl+Z` / `Ctrl+Shift+Z`) and exports/imports versioned JSON workspace archives with duplicate-ID deduplication.

---

## Architecture & Data Flow

```text
+-------------------------------------------------------------------------+
|              Browser UI / Keyboard Shortcuts ('/', Ctrl+Z)              |
|   Composer (Text/Checklist)  |  Masonry Cards  |  Label & View Filters  |
+----------------------+-------+--------+--------+-----------+------------+
                       |                |                    |
                       v                v                    v
+-------------------------------------------------------------------------+
|                       KeepWorkspace (State Engine)                      |
|  - Mutation commands: create, update, toggleNoteKind, archive, trash    |
|  - Automatic #hashtag parser & label normalizer                         |
|  - Bounded Undo / Redo snapshot ring (depth = 25)                       |
|  - 7-day trash retention reaper & JSON import/export serializer         |
+-------------------+---------------------------------+-------------------+
                    |                                 |
                    v                                 v
     +------------------------------+   +------------------------------+
     |       NoteSearchIndex        |   |        StorageBackend        |
     | - Inverted token -> Set<id>  |   | - LocalKeepStorage (Browser) |
     | - Multi-token prefix AND     |   | - MemoryKeepStorage (Tests)  |
     +------------------------------+   +------------------------------+
```

---

## Module Responsibilities

| Module | Path | Responsibility |
| :--- | :--- | :--- |
| **Types & Contracts** | `src/types.ts` | Note schemas (`KeepNote`, `ChecklistItem`), lifecycle/color unions, query facets, and `StorageBackend` interface. |
| **Inverted Search & Tags** | `src/search.ts` | `#hashtag` regex extractor, tokenizer, `NoteSearchIndex` prefix matcher, and `PINNED` / `OTHERS` partitioner. |
| **Storage Adapters** | `src/storage.ts` | Pluggable `LocalKeepStorage` (`localStorage` persistence) and `MemoryKeepStorage` (isolated headless testing). |
| **Workspace Core** | `src/store.ts` | Note CRUD, text $\leftrightarrow$ checklist modality converter, archive/trash/pin invariants, 7-day trash reaper, and Undo/Redo stack. |
| **Web Client & Styling** | `src/main.ts`, `public/*` | Zero-gradient `#FAF9F6` / `#111312` editorial masonry UI, live search binding, color tint cycling, and JSON backup exporter. |

---

## Design Decisions & Trade-offs

1. **In-Memory Inverted Token Index vs. Linear Substring Scanning**
   - *Decision:* Tokenize note titles, bodies, checklist rows, and labels into `Map<token, Set<noteId>>` upon commit and evaluate multi-word searches via set intersection.
   - *Trade-off:* Uses a few kilobytes of RAM to index hundreds of notes, keeping keystroke-by-keystroke live search responsive and naturally handling out-of-order multi-term queries (e.g., `"raft timeout"` matching title `"Distributed Consensus #raft"` + body `"Leader election timeout"`).
2. **Keep-Authentic Pin $\leftrightarrow$ Archive State Transitions**
   - *Decision:* Enforce the invariant that `archived` and `trashed` notes always have `pinned = false`, while explicitly pinning an archived note automatically transitions its status back to `active`.
   - *Trade-off:* Prevents hidden archived cards from ghost-populating the `PINNED` board while matching user mental models when promoting an archived reference card back to active focus.
3. **Pluggable `StorageBackend` Interface**
   - *Decision:* Inject `StorageBackend` into `KeepWorkspace` rather than coupling methods directly to `window.localStorage`.
   - *Trade-off:* Allows full lifecycle, undo/redo, and 7-day retention unit tests to execute deterministically in `bun test` without DOM globals.

---

## Time & Space Complexity

| Operation | Time Complexity | Space Complexity | Notes |
| :--- | :---: | :---: | :--- |
| Note Mutation + Index Rebuild | $O(N \cdot W)$ | $O(V)$ | $N =$ note count, $W =$ avg words/note, $V =$ vocabulary size. |
| Multi-Term Prefix Search | $O(Q \cdot V + N \log N)$ | $O(N)$ | $Q =$ query tokens; sorts matching notes by `updatedAt DESC`. |
| Text $\leftrightarrow$ Checklist Convert | $O(L)$ | $O(L)$ | $L =$ character / line count of target note. |
| Undo / Redo Step | $O(N)$ | $O(D \cdot N)$ | Bounded history depth $D = 25$ snapshots. |

---

## Edge Cases Handled

- **Blank Note Rejection:** Submitting a note with whitespace-only title, empty body, and zero non-empty checklist lines is rejected cleanly without polluting workspace state or undo stacks.
- **Markdown Bullet Stripping on Checklist Conversion:** Converting a text note containing `- [x] item` or `* item` prefixes into a checklist strips leading bullet syntax so converted items don't display redundant `- ` characters.
- **Duplicate IDs During JSON Backup Import:** Importing a previously exported JSON backup skips existing note IDs idempotently instead of duplicating cards or corrupting index sets.
- **Global Shortcut Focus Guard:** Pressing `/` focuses the search bar only when focus is outside `<input>` and `<textarea>` elements so typing dates or URLs inside notes is never hijacked.

---

## Usage & Verification Commands

```bash
# Install dependencies
bun install

# Typecheck & lint strict TypeScript
make lint

# Run unit & integration test suite
make test

# Build production static bundle into ./dist
make build

# Preview static site locally
make serve
```

---

## Key Engineering Learnings

- **Coupling Inline `#hashtags` with Structured Labels:** Merging regex-extracted `#tags` from freeform prose with explicit label lists lets keyboard-first users categorize notes mid-sentence without reaching for a separate tag-picker modal.
- **Separating Active vs. Completed Checklist Rendering Order:** Rendering unchecked items above checked items at the view layer while preserving stable logical IDs in storage keeps active action items prominent without scrambling user list ordering on accidental double-toggles.

---

## License

MIT License © 2026 Jinto Josan / jmjlabs
