import { LocalKeepStorage } from "./storage";
import { KeepWorkspace } from "./store";
import type { KeepNote, NoteColor, NoteKind, NoteStatus } from "./types";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function seedStarterNotesIfEmpty(workspace: KeepWorkspace): void {
  const existing = workspace.query({ status: "active" });
  const archived = workspace.query({ status: "archived" });
  if (existing.pinned.length + existing.others.length + archived.others.length > 0) {
    return;
  }

  workspace.createNote({
    kind: "checklist",
    title: "Production Release Gate #architecture #ops",
    checklist: [
      { text: "Verify SQLite WAL journal checkpoint tolerances", checked: true },
      { text: "Audit Content-Security-Policy headers across views", checked: true },
      { text: "Benchmark inverted-index prefix query under 10k cards", checked: false },
    ],
    color: "sage",
    pinned: true,
  });

  workspace.createNote({
    kind: "text",
    title: "Field Note: Zero-Gradient Editorial UI #design",
    body: "Warm paper (#FAF9F6), matte charcoal (#111312), and crisp 1px borders keep dense engineering workspaces readable for hours.",
    color: "sand",
    pinned: false,
  });
}

function bootstrap(): void {
  const workspace = new KeepWorkspace(new LocalKeepStorage());
  seedStarterNotesIfEmpty(workspace);
  workspace.purgeExpiredTrash();

  let activeView: "active" | "reminders" | "archived" | "trashed" = "active";
  let selectedLabel: string | null = null;
  let searchQuery = "";
  let composerKind: NoteKind = "text";
  let composerColor: NoteColor = "paper";

  const searchInput = document.getElementById("search-input") as HTMLInputElement | null;
  const undoBtn = document.getElementById("undo-btn") as HTMLButtonElement | null;
  const redoBtn = document.getElementById("redo-btn") as HTMLButtonElement | null;
  const exportBtn = document.getElementById("export-btn") as HTMLButtonElement | null;
  const viewNav = document.getElementById("view-nav");
  const labelsNav = document.getElementById("labels-nav");

  const composerCard = document.getElementById("composer-card");
  const composerForm = document.getElementById("composer-form") as HTMLFormElement | null;
  const compTitle = document.getElementById("comp-title") as HTMLInputElement | null;
  const compBody = document.getElementById("comp-body") as HTMLTextAreaElement | null;
  const compKindBtn = document.getElementById("comp-kind-btn") as HTMLButtonElement | null;
  const compSwatches = document.getElementById("comp-swatches");
  const compPin = document.getElementById("comp-pin") as HTMLInputElement | null;
  const compReminder = document.getElementById("comp-reminder") as HTMLInputElement | null;

  const trashBar = document.getElementById("trash-bar");
  const emptyTrashBtn = document.getElementById("empty-trash-btn");
  const pinnedSection = document.getElementById("pinned-section");
  const pinnedGrid = document.getElementById("pinned-grid");
  const othersLabel = document.getElementById("others-label");
  const othersGrid = document.getElementById("others-grid");

  const renderCard = (note: KeepNote): string => {
    const titleHtml = note.title
      ? `<div class="note-title">${escapeHtml(note.title)}</div>`
      : "";

    let contentHtml = "";
    if (note.kind === "text") {
      contentHtml = `<div class="note-body">${escapeHtml(note.body)}</div>`;
    } else {
      const activeItems = note.checklist.filter((i) => !i.checked);
      const doneItems = note.checklist.filter((i) => i.checked);
      const ordered = [...activeItems, ...doneItems];
      contentHtml = `<ul class="checklist">${ordered
        .map(
          (item) => `<li class="${item.checked ? "done" : ""}">
            <input type="checkbox" data-chk-note="${note.id}" data-chk-id="${item.id}" ${item.checked ? "checked" : ""} />
            <span>${escapeHtml(item.text)}</span>
          </li>`
        )
        .join("")}</ul>`;
    }

    const reminderChip = note.reminderAt
      ? `<span class="tag-chip reminder-chip">Due ${new Date(note.reminderAt).toISOString().slice(0, 10)}</span>`
      : "";
    const labelChips = note.labels
      .map((l) => `<span class="tag-chip">#${escapeHtml(l)}</span>`)
      .join("");

    let actionsHtml = "";
    if (note.status === "trashed") {
      actionsHtml = `
        <button type="button" class="btn-outline" data-act="restore" data-id="${note.id}">Restore</button>
        <button type="button" class="btn-outline" data-act="purge" data-id="${note.id}">Delete Forever</button>
      `;
    } else {
      actionsHtml = `
        <button type="button" class="btn-outline" data-act="pin" data-id="${note.id}">${note.pinned ? "Unpin" : "Pin"}</button>
        <button type="button" class="btn-outline" data-act="kind" data-id="${note.id}">${note.kind === "text" ? "To List" : "To Text"}</button>
        <button type="button" class="btn-outline" data-act="color" data-id="${note.id}">Tint</button>
        <button type="button" class="btn-outline" data-act="dup" data-id="${note.id}">Copy</button>
        <button type="button" class="btn-outline" data-act="archive" data-id="${note.id}">${note.status === "archived" ? "Unarchive" : "Archive"}</button>
        <button type="button" class="btn-outline" data-act="trash" data-id="${note.id}">Trash</button>
      `;
    }

    return `<article class="note-card card-color-${note.color}">
      <div class="note-header">${titleHtml}</div>
      ${contentHtml}
      ${reminderChip || labelChips ? `<div class="tag-row">${reminderChip}${labelChips}</div>` : ""}
      <div class="card-actions">${actionsHtml}</div>
    </article>`;
  };

  const renderAll = (): void => {
    if (undoBtn) undoBtn.disabled = !workspace.canUndo();
    if (redoBtn) redoBtn.disabled = !workspace.canRedo();

    if (composerCard) {
      composerCard.style.display =
        activeView === "active" || activeView === "reminders" ? "block" : "none";
    }
    if (trashBar) {
      trashBar.style.display = activeView === "trashed" ? "flex" : "none";
    }

    // Labels sidebar
    if (labelsNav) {
      const labels = workspace.listAllLabels();
      labelsNav.innerHTML =
        labels.length === 0
          ? `<span style="font-family:var(--mono);font-size:0.74rem;color:var(--muted)">Use #tag in notes</span>`
          : labels
              .map(
                (item) =>
                  `<button type="button" class="nav-item ${selectedLabel === item.label ? "active" : ""}" data-label="${escapeHtml(item.label)}">#${escapeHtml(item.label)} (${item.count})</button>`
              )
              .join("");
    }

    const statusParam: NoteStatus =
      activeView === "archived"
        ? "archived"
        : activeView === "trashed"
          ? "trashed"
          : "active";

    const { pinned, others } = workspace.query({
      status: statusParam,
      onlyReminders: activeView === "reminders",
      label: selectedLabel,
      search: searchQuery,
    });

    if (pinnedSection && pinnedGrid && othersLabel) {
      if (pinned.length > 0) {
        pinnedSection.style.display = "block";
        othersLabel.style.display = others.length > 0 ? "block" : "none";
        pinnedGrid.innerHTML = pinned.map(renderCard).join("");
      } else {
        pinnedSection.style.display = "none";
        othersLabel.style.display = "none";
        pinnedGrid.innerHTML = "";
      }
    }

    if (othersGrid) {
      othersGrid.innerHTML =
        others.length === 0 && pinned.length === 0
          ? `<p style="font-family:var(--mono);font-size:0.8rem;color:var(--muted)">No matching notes in this view.</p>`
          : others.map(renderCard).join("");
    }
  };

  const handleGridClick = (e: Event): void => {
    const target = e.target as HTMLElement;
    const chk = target.closest<HTMLInputElement>("input[data-chk-note]");
    if (chk && chk.dataset.chkNote && chk.dataset.chkId) {
      workspace.toggleChecklistItem(chk.dataset.chkNote, chk.dataset.chkId);
      renderAll();
      return;
    }

    const btn = target.closest<HTMLButtonElement>("button[data-act]");
    if (!btn || !btn.dataset.act || !btn.dataset.id) return;
    const id = btn.dataset.id;
    const note = workspace.getNote(id);
    if (!note) return;

    const paletteCycle: NoteColor[] = ["paper", "sage", "sand", "clay", "slate", "mist"];

    switch (btn.dataset.act) {
      case "pin":
        workspace.updateNote(id, { pinned: !note.pinned });
        break;
      case "kind":
        workspace.toggleNoteKind(id);
        break;
      case "color": {
        const nextIdx = (paletteCycle.indexOf(note.color) + 1) % paletteCycle.length;
        workspace.setColor(id, paletteCycle[nextIdx]!);
        break;
      }
      case "dup":
        workspace.duplicateNote(id);
        break;
      case "archive":
        workspace.archiveNote(id);
        break;
      case "trash":
        workspace.trashNote(id);
        break;
      case "restore":
        workspace.restoreNote(id);
        break;
      case "purge":
        workspace.deletePermanently(id);
        break;
    }
    renderAll();
  };

  pinnedGrid?.addEventListener("click", handleGridClick);
  othersGrid?.addEventListener("click", handleGridClick);

  viewNav?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-view]");
    if (!btn || !btn.dataset.view) return;
    activeView = btn.dataset.view as typeof activeView;
    selectedLabel = null;
    viewNav.querySelectorAll(".nav-item").forEach((el) => el.classList.toggle("active", el === btn));
    renderAll();
  });

  labelsNav?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-label]");
    if (!btn || !btn.dataset.label) return;
    selectedLabel = selectedLabel === btn.dataset.label ? null : btn.dataset.label;
    renderAll();
  });

  compKindBtn?.addEventListener("click", () => {
    composerKind = composerKind === "text" ? "checklist" : "text";
    compKindBtn.textContent = `Mode: ${composerKind === "text" ? "Text" : "Checklist"}`;
    if (compBody) {
      compBody.placeholder =
        composerKind === "checklist"
          ? "Enter one checklist item per line..."
          : "Take a note... (supports inline #hashtags)";
    }
  });

  compSwatches?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-color]");
    if (!btn || !btn.dataset.color) return;
    composerColor = btn.dataset.color as NoteColor;
    compSwatches
      .querySelectorAll(".swatch")
      .forEach((s) => s.classList.toggle("active", s === btn));
  });

  composerForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = compTitle?.value ?? "";
    const rawBody = compBody?.value ?? "";
    const pinned = compPin?.checked ?? false;
    const remDate = compReminder?.value ? Date.parse(compReminder.value) : null;

    if (!title.trim() && !rawBody.trim()) return;

    if (composerKind === "checklist") {
      const items = rawBody
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0)
        .map((text) => ({ text, checked: false }));
      workspace.createNote({
        kind: "checklist",
        title,
        checklist: items,
        color: composerColor,
        pinned,
        reminderAt: Number.isFinite(remDate) ? remDate : null,
      });
    } else {
      workspace.createNote({
        kind: "text",
        title,
        body: rawBody,
        color: composerColor,
        pinned,
        reminderAt: Number.isFinite(remDate) ? remDate : null,
      });
    }

    composerForm.reset();
    renderAll();
  });

  searchInput?.addEventListener("input", () => {
    searchQuery = searchInput.value;
    renderAll();
  });

  emptyTrashBtn?.addEventListener("click", () => {
    workspace.emptyTrash();
    renderAll();
  });

  undoBtn?.addEventListener("click", () => {
    workspace.undo();
    renderAll();
  });

  redoBtn?.addEventListener("click", () => {
    workspace.redo();
    renderAll();
  });

  exportBtn?.addEventListener("click", () => {
    const blob = new Blob([workspace.exportJson()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `keep-backup-${Date.now()}.json`;
    a.click();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== searchInput && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA") {
      e.preventDefault();
      searchInput?.focus();
    } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
      if (document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA") return;
      e.preventDefault();
      if (e.shiftKey) workspace.redo();
      else workspace.undo();
      renderAll();
    }
  });

  renderAll();
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  bootstrap();
}
