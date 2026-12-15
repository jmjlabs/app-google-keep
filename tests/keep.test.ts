import { describe, expect, test } from "bun:test";
import { extractHashtags } from "../src/search";
import { MemoryKeepStorage } from "../src/storage";
import { KeepWorkspace } from "../src/store";

describe("KeepWorkspace Fast Capture, Checklists & Inverted Search Suite", () => {
  test("extracts #hashtags automatically, partitions pinned vs unpinned, and indexes prefix queries", () => {
    const ws = new KeepWorkspace(new MemoryKeepStorage());

    const n1 = ws.createNote(
      {
        title: "Distributed Consensus #raft #systems",
        body: "Leader election timeout bounds",
        pinned: false,
      },
      1000
    );
    const n2 = ws.createNote(
      {
        kind: "checklist",
        title: "Grocery Run",
        checklist: [{ text: "Matcha green tea #errands" }, { text: "Oat milk" }],
        pinned: true,
        color: "sage",
      },
      2000
    );

    expect(extractHashtags("Hello #Rust_2024 and #go-net")).toEqual(["rust_2024", "go-net"]);
    expect(n1.labels).toEqual(["raft", "systems"]);
    expect(n2.labels).toEqual(["errands"]);

    const activeBoard = ws.query({ status: "active" });
    expect(activeBoard.pinned.map((n) => n.id)).toEqual([n2.id]);
    expect(activeBoard.others.map((n) => n.id)).toEqual([n1.id]);

    // Inverted-index prefix search finds checklist item "Matcha"
    const searchMatcha = ws.query({ search: "matc" });
    expect(searchMatcha.pinned).toHaveLength(1);
    expect(searchMatcha.others).toHaveLength(0);

    // Multi-facet label + color filtering
    expect(ws.query({ label: "raft" }).others).toHaveLength(1);
    expect(ws.query({ color: "sage" }).pinned).toHaveLength(1);
  });

  test("converts bidirectionally between text and checklist modalities and toggles items", () => {
    const ws = new KeepWorkspace(new MemoryKeepStorage());
    const note = ws.createNote({
      kind: "text",
      title: "Sprint Tasks",
      body: "- Setup Bun CI\n- Configure GitHub Pages\n- Write integration tests",
    });

    const asList = ws.toggleNoteKind(note.id);
    expect(asList.kind).toBe("checklist");
    expect(asList.checklist).toHaveLength(3);
    expect(asList.checklist[0]?.text).toBe("Setup Bun CI");

    const toggled = ws.toggleChecklistItem(note.id, asList.checklist[0]!.id);
    expect(toggled.checklist[0]?.checked).toBe(true);

    const added = ws.addChecklistItem(note.id, "Publish release #ship");
    expect(added.checklist).toHaveLength(4);
    expect(added.labels).toContain("ship");

    const backToText = ws.toggleNoteKind(note.id);
    expect(backToText.kind).toBe("text");
    expect(backToText.body).toContain("Setup Bun CI");
    expect(backToText.checklist).toHaveLength(0);
  });

  test("manages archive, trash, 7-day auto-purge, undo/redo history, and JSON backup import", () => {
    const ws = new KeepWorkspace(new MemoryKeepStorage());
    const n = ws.createNote({ title: "Architecture Memo", body: "Immutable snapshots", pinned: true }, 1000);

    // Archiving automatically unpins the card
    const archived = ws.archiveNote(n.id, 2000);
    expect(archived.status).toBe("archived");
    expect(archived.pinned).toBe(false);
    expect(ws.query({ status: "active" }).pinned).toHaveLength(0);
    expect(ws.query({ status: "archived" }).others).toHaveLength(1);

    // Pinning an archived card restores it to active pinned board
    const repinned = ws.updateNote(n.id, { pinned: true }, 3000);
    expect(repinned.status).toBe("active");
    expect(repinned.pinned).toBe(true);

    // Soft-trash & 7-day retention purge check
    ws.trashNote(n.id, 10_000);
    expect(ws.purgeExpiredTrash(10_000 + 3 * 86_400_000)).toBe(0); // Only 3 days elapsed

    // Undo restores note out of trash back to active pinned!
    expect(ws.undo()).toBe(true);
    expect(ws.getNote(n.id)?.status).toBe("active");

    // Redo re-applies trash
    expect(ws.redo()).toBe(true);
    expect(ws.getNote(n.id)?.status).toBe("trashed");

    // Purge after 8 days removes expired trash permanently
    expect(ws.purgeExpiredTrash(10_000 + 8 * 86_400_000)).toBe(1);
    expect(ws.getNote(n.id)).toBeNull();

    // JSON export / import round-trip
    ws.createNote({ title: "Portable Note", body: "Backup payload" });
    const dump = ws.exportJson();

    const ws2 = new KeepWorkspace(new MemoryKeepStorage());
    expect(ws2.importJson(dump)).toBe(1);
    expect(ws2.query().others[0]?.title).toBe("Portable Note");
  });
});
