import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from "@angular/core";

import { api, type Artifact } from "./api";
import { ThemeService } from "./theme";
import { IconComponent } from "./ui";

type OfficeKind = "docx" | "xlsx" | "pptx";

type MountedHandle = {
  kind: OfficeKind;
  destroy: () => void;
  setEditable?: (edit: boolean) => void;
  recalculate?: () => void;
  exportBytes?: () => Promise<Blob | null>;
};

let pptxCssLoaded = false;
let docxWasmConfigured = false;
let xlsxWasmConfigured = false;
let pptxWasmConfigured = false;

function ensurePptxCss() {
  if (pptxCssLoaded || typeof document === "undefined") return;
  pptxCssLoaded = true;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/assets/office-wasm/pptx/index.css";
  document.head.appendChild(link);
}

@Component({
  selector: "conclave-office-viewer",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  host: {
    "(window:beforeunload)": "onBeforeUnload($event)",
  },
  template: `
    <div class="office-wrap">
      <div class="office-bar">
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
          <span class="lbl" style="font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em">
            Extend-HQ {{ kind().toUpperCase() }}
          </span>
          @if (kind() === "docx" || kind() === "xlsx") {
            <button class="btn small" type="button" [disabled]="loading() || saving() || !!initError()"
              (click)="toggleEditMode()">
              <conclave-icon name="edit" [size]="13" />
              {{ editMode() ? "Editing enabled" : "Enable live editing" }}
            </button>
          }
          @if (kind() === "xlsx" && !loading() && !initError()) {
            <button class="btn small" type="button" (click)="recalculate()">
              <conclave-icon name="refresh" [size]="13" />Recalculate
            </button>
          }
          @if (dirty()) {
            <span class="lbl" style="color: var(--warn-ink); font-weight: 600">Unsaved edits</span>
          }
        </div>
        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap">
          @if (editMode() && (kind() === "docx" || kind() === "xlsx")) {
            <input class="office-note-input" [value]="saveNote()"
              (input)="saveNote.set($any($event.target).value)"
              placeholder="Optional change note…" />
            <button class="btn primary small" type="button" [disabled]="saving()" (click)="saveNewVersion()">
              <conclave-icon name="save" [size]="13" />
              {{ saving() ? "Saving…" : ("Save as v" + ((version() || 1) + 1)) }}
            </button>
          }
        </div>
      </div>

      @if (saveStatus()) {
        <div class="safe-note" style="margin: 8px 10px 0">{{ saveStatus() }}</div>
      }
      @if (saveError()) {
        <!-- M10: Save failure displays inline WITHOUT hiding the user's open editor! -->
        <div class="alert-box" role="alert" style="margin: 8px 10px 0; display: flex; justify-content: space-between; align-items: center; gap: 8px">
          <span><b>Could not save new version:</b> {{ saveError() }}</span>
          <button class="link-btn" type="button" (click)="saveError.set(null)">Dismiss</button>
        </div>
      }
      @if (initError()) {
        <div class="alert-box" role="alert" style="margin: 10px">
          <div><b>Could not initialize interactive Office viewer:</b> {{ initError() }}</div>
          <div class="lbl" style="margin-top: 6px">
            Switch to the <b>Extracted text</b> tab above to read indexed passages, or download the original file.
          </div>
        </div>
      }
      @if (loading()) {
        <div class="office-loading">
          <span class="dot running"></span>
          <span>Loading Extend-HQ Rust/WASM {{ kind().toUpperCase() }} engine…</span>
        </div>
      }
      <div #mountEl class="office-canvas" [style.display]="initError() ? 'none' : 'block'"></div>
    </div>
  `,
})
export class OfficeViewerComponent implements OnDestroy {
  readonly spaceId = input.required<string>();
  readonly artifactId = input.required<string>();
  readonly fileName = input.required<string>();
  readonly kind = input.required<OfficeKind>();
  readonly version = input<number>(1);
  readonly saved = output<Artifact>();

  private readonly theme = inject(ThemeService);
  private readonly mountEl = viewChild<ElementRef<HTMLElement>>("mountEl");

  protected readonly loading = signal(true);
  protected readonly initError = signal<string | null>(null);
  protected readonly saveError = signal<string | null>(null);
  protected readonly editMode = signal(false);
  protected readonly dirty = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveNote = signal("");
  protected readonly saveStatus = signal<string | null>(null);

  private handle?: MountedHandle;
  private unsubDirty?: () => void;
  private mountSeq = 0;

  /** M8: Used by ArtifactDrawerComponent to warn before discarding unsaved edits on Escape/close/version switch. */
  hasUnsavedChanges(): boolean {
    return this.dirty();
  }

  protected onBeforeUnload(e: BeforeUnloadEvent): void {
    if (this.dirty()) {
      e.preventDefault();
      e.returnValue = "";
    }
  }

  constructor() {
    effect((onCleanup) => {
      const aid = this.artifactId();
      const k = this.kind();
      const name = this.fileName();
      const el = this.mountEl()?.nativeElement;
      if (!aid || !el) return;

      const seq = ++this.mountSeq;
      this.cleanup();
      this.loading.set(true);
      this.initError.set(null);
      this.saveError.set(null);
      this.editMode.set(false);
      this.dirty.set(false);
      this.saveStatus.set(null);

      void this.mountViewer(seq, el, aid, k, name);

      onCleanup(() => {
        if (this.mountSeq === seq) {
          this.mountSeq++;
        }
        this.cleanup();
      });
    });
  }

  ngOnDestroy(): void {
    this.mountSeq++;
    this.cleanup();
  }

  private cleanup() {
    if (this.unsubDirty) {
      try {
        this.unsubDirty();
      } catch {
        /* ignore */
      }
      this.unsubDirty = undefined;
    }
    if (this.handle) {
      try {
        this.handle.destroy();
      } catch {
        /* ignore teardown error */
      }
      this.handle = undefined;
    }
    const el = this.mountEl()?.nativeElement;
    if (el) el.innerHTML = "";
  }

  private async mountViewer(
    seq: number,
    container: HTMLElement,
    artifactId: string,
    kind: OfficeKind,
    fileName: string,
  ) {
    try {
      const { bytes } = await api.artifactBytes(artifactId);
      if (this.mountSeq !== seq) return;

      if (kind === "docx") {
        const mod = await import("@extend-ai/react-docx/vanilla");
        if (this.mountSeq !== seq) return;
        // HIGH 3: setWasmSource must be called at most once per page lifetime before first parse!
        if (!docxWasmConfigured) {
          mod.setWasmSource("/assets/office-wasm/docx_wasm_bg.wasm");
          docxWasmConfigured = true;
        }
        const viewer = mod.createDocxViewer(container, {
          file: bytes,
          fileName,
          mode: "read-only",
          height: "100%",
        });
        // HIGH-2 / M7: Track real document edits (canUndo updates on typing/paste/delete; historyRevision on undo/redo)
        // without falsely marking dirty when merely toggling Edit mode!
        let baseHistRev: number | null = null;
        const unsub = viewer.subscribe(() => {
          if (this.mountSeq !== seq) return;
          const ctrl = viewer.getController();
          if (ctrl && !ctrl.isLoading) {
            if (baseHistRev === null) {
              baseHistRev = ctrl.historyRevision;
            } else {
              this.dirty.set(ctrl.canUndo || ctrl.historyRevision !== baseHistRev);
            }
          }
        });
        this.unsubDirty = unsub;
        this.handle = {
          kind,
          destroy: () => viewer.destroy(),
          setEditable: (ed) => viewer.setOptions({ mode: ed ? "edit" : "read-only" }),
          exportBytes: async () => {
            const ctrl = viewer.getController();
            if (!ctrl) return null;
            const buf = await ctrl.getDocxBytes();
            return new Blob([buf], {
              type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            });
          },
        };
      } else if (kind === "xlsx") {
        const mod = await import("@extend-ai/react-xlsx/vanilla");
        if (this.mountSeq !== seq) return;
        if (!xlsxWasmConfigured) {
          mod.setWasmSource("/assets/office-wasm/duke_sheets_wasm_bg.wasm");
          xlsxWasmConfigured = true;
        }
        const viewer = mod.createXlsxViewer(container, {
          file: bytes,
          fileName,
          readOnly: true,
          isDark: this.theme.isDark(),
          height: "100%",
        });
        let baseRev: number | null = null;
        const unsub = viewer.subscribe(() => {
          if (this.mountSeq !== seq) return;
          const ctrl = viewer.getController();
          if (ctrl && !ctrl.isLoading) {
            if (baseRev === null) {
              baseRev = ctrl.revision;
            } else {
              this.dirty.set(ctrl.revision !== baseRev);
            }
          }
        });
        this.unsubDirty = unsub;
        this.handle = {
          kind,
          destroy: () => viewer.destroy(),
          setEditable: (ed) => viewer.setOptions({ readOnly: !ed }),
          recalculate: () => viewer.getController()?.recalculate(),
          exportBytes: async () => {
            const ctrl = viewer.getController();
            if (!ctrl) return null;
            const arr = await ctrl.getXlsxBytes();
            if (!arr) return null;
            return new Blob([arr.slice()], {
              type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            });
          },
        };
      } else {
        ensurePptxCss();
        const mod = await import("@extend-ai/react-pptx/vanilla");
        if (this.mountSeq !== seq) return;
        if (!pptxWasmConfigured) {
          mod.setWasmSource("/assets/office-wasm/pptx_wasm_bg.wasm");
          pptxWasmConfigured = true;
        }
        const viewer = mod.createPptxViewer(container, {
          source: bytes,
          height: "100%",
          showToolbar: true,
          showThumbnails: true,
          showNotes: true,
        });
        this.handle = {
          kind,
          destroy: () => viewer.destroy(),
        };
      }
      if (this.mountSeq === seq) this.loading.set(false);
    } catch (err) {
      if (this.mountSeq === seq) {
        this.loading.set(false);
        this.initError.set((err as Error).message || "Failed to load Office viewer.");
      }
    }
  }

  protected toggleEditMode() {
    const next = !this.editMode();
    // Blocker 3: Switching XLSX back to read-only reloads the workbook inside @extend-ai/react-xlsx,
    // which discards unsaved cell edits unless the user explicitly confirms!
    if (!next && this.kind() === "xlsx" && this.dirty()) {
      if (!window.confirm("Turning off live editing reloads the spreadsheet and discards your unsaved edits. Discard changes?")) {
        return;
      }
      this.dirty.set(false);
    }
    this.editMode.set(next);
    this.saveStatus.set(null);
    this.saveError.set(null);
    this.handle?.setEditable?.(next);
  }

  protected recalculate() {
    this.handle?.recalculate?.();
  }

  protected async saveNewVersion() {
    if (!this.handle?.exportBytes || this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    this.saveStatus.set(null);
    // Blocker 1: Lock editor via DOM `inert` (NEVER call setEditable(false), which reloads XLSX and wipes edits!).
    this.mountEl()?.nativeElement.toggleAttribute("inert", true);
    try {
      const blob = await this.handle.exportBytes();
      if (!blob || blob.size === 0) {
        throw new Error("Document is still loading or cannot be serialized yet.");
      }
      const created = await api.saveArtifactVersion(
        this.spaceId(),
        this.artifactId(),
        blob,
        this.fileName(),
        this.saveNote().trim(),
        true,
      );
      this.saveNote.set("");
      this.dirty.set(false);
      this.saveStatus.set(`Saved as v${created.version ?? (this.version() + 1)}.`);
      this.editMode.set(false);
      this.saved.emit(created);
    } catch (err) {
      // M10: Report save error inline without hiding or reloading the open editor!
      this.saveError.set((err as Error).message || "Could not save new version.");
    } finally {
      this.mountEl()?.nativeElement.toggleAttribute("inert", false);
      this.saving.set(false);
    }
  }
}
