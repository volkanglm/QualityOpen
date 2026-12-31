import {
  useRef,
  useCallback,
  useState,
  useEffect,
  useMemo,
} from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Upload,
  FileText,
  Lock,
  Unlock,
  X,
  Search,
  MessageSquare,
  List,
  Columns,
  StickyNote,
  ChevronDown,
  ArrowLeft,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  RotateCw,
  UserCircle,
} from "lucide-react";
import { useT } from "@/lib/i18n";
import { useAppStore } from "@/store/app.store";
import { useProjectStore } from "@/store/project.store";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { SettingsPage } from "@/pages/SettingsPage";
import { AnalysisPage } from "@/pages/AnalysisPage";
import { ReflexivityPage } from "@/pages/ReflexivityPage";
import { SearchHighlighter } from "@/components/editor/SearchHighlighter";
import { FloatingMenu, type FloatingMenuPos } from "@/components/editor/FloatingMenu";
import { ContextCodeMenu } from "@/components/editor/ContextCodeMenu";
import { CodeAssignPanel } from "@/components/editor/CodeAssignPanel";
import { CodingStripes } from "@/components/editor/CodingStripes";
import { NotesPanel } from "@/components/editor/NotesPanel";
import { SegmentPopover } from "@/components/editor/SegmentPopover";
import { LineNumbers } from "@/components/editor/LineNumbers";
import { PdfRenderer } from "@/components/editor/PdfRenderer";
import { DatabaseView } from "@/components/panels/DatabaseView";
import { MediaWorkspace } from "@/components/workspace/MediaWorkspace";
import { ImageWorkspace } from "@/components/workspace/ImageWorkspace";
import { DocumentContextDrawer } from "@/components/modals/DocumentContextDrawer";
import { ConceptMapBoard } from "@/components/ConceptMapBoard";
import { MemosPage } from "@/pages/MemosPage";
import { importFile, getFileCategory, ACCEPTED_EXTENSIONS } from "@/lib/fileImport";
import { countWords, cn } from "@/lib/utils";

const HIGHLIGHT_COLOR = "#fcd34d";

// ─── Reading typography ───────────────────────────────────────────────────────
const PROSE_STYLE: React.CSSProperties = {
  fontFamily: '"Charter", "Georgia", "Times New Roman", serif',
  fontSize: "16px",
  lineHeight: "1.90",
  letterSpacing: "0.01em",
  color: "var(--text-primary)",
  maxWidth: "68ch",
  margin: "0 auto",
  userSelect: "text",
  cursor: "text",
};

const PROSE_CLASS = "px-8 py-10 w-full outline-none";

// ─── Component ────────────────────────────────────────────────────────────────

export function CenterPanel() {
  const t = useT();
  const {
    activeDocumentId,
    activeProjectId,
    activeView,
    activeCodeFilters,
    filterLogic,
    searchQuery,
    chatOpen,
    showLineNumbers,
    setActiveSelection,
    setActiveDocument,
    toggleCodeFilter,
    clearCodeFilters,
    setFilterLogic,
    setChatOpen,
    setSearchQuery,
    toggleLineNumbers,
    splitView,
    toggleSplitView,
    openSemanticSearch,
  } = useAppStore();

  const {
    documents,
    codes,
    segments,
    createCode,
    createDocument,
    addSegment,
    addSegments,
    addCodeToSegment,
    removeSegmentCode,
    updateSegmentMemo,
    setSegmentWeight,
    deleteSegment,
    updateDocument,
    undo,
    redo,
    textScale,
    setTextScale,
  } = useProjectStore();
  // Using full store is okay here because CenterPanel is a major container, 
  // but let's ensure child components are optimized.

  const doc = documents.find((d) => d.id === activeDocumentId);
  const format = doc?.format ?? "text";
  const projectCodes = useMemo(() => codes.filter((c) => c.projectId === activeProjectId), [codes, activeProjectId]);
  const docSegments = useMemo(() => segments.filter((s) => s.documentId === activeDocumentId), [segments, activeDocumentId]);

  // ── UI state ──
  const [editMode, setEditMode] = useState(false);
  const [editContent, setEditContent] = useState(doc?.content ?? "");
  const [floatPos, setFloatPos] = useState<FloatingMenuPos | null>(null);
  const [codePanelSel, setCodePanelSel] = useState<FloatingMenuPos | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; pos: FloatingMenuPos } | null>(null);
  const [activeSegPopover, setActiveSegPopover] = useState<{
    segmentId: string;
    x: number;
    y: number;
    autoFocusMemo?: boolean;
    cleanupIfEmpty?: boolean;
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const isDragOver = useAppStore((s) => s.isDragOver);
  const [pdfTextLength, setPdfTextLength] = useState(0);
  const [noteExpanded, setNoteExpanded] = useState(false);
  const [noteVal, setNoteVal] = useState(doc?.note ?? "");
  const [searchOpen, setSearchOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [isAutoCoding, setIsAutoCoding] = useState(false);

  const autoCodeMatches = useMemo(() => {
    if (!searchOpen || !searchQuery.trim() || !doc?.content) return [];
    let pattern = searchQuery;
    if (!useRegex) pattern = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); // escape regex
    if (wholeWord) pattern = `\\b${pattern}\\b`;
    const flags = matchCase ? "g" : "gi";
    try {
      const regex = new RegExp(pattern, flags);
      const matches = Array.from(doc.content.matchAll(regex));
      return matches.map((m) => ({
        start: m.index,
        end: m.index + m[0].length,
        text: m[0],
      }));
    } catch { return []; }
  }, [searchOpen, searchQuery, doc?.content, useRegex, matchCase, wholeWord]);

  const readerRef = useRef<HTMLDivElement>(null);
  const readerContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // deepsource-ignore-next-line JS-W1042
  const saveTimer = useRef<number | undefined>(undefined);
  // deepsource-ignore-next-line JS-W1042
  const noteSaveTimer = useRef<number | undefined>(undefined);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [readerHeight, setReaderHeight] = useState(600);

  // Keep editContent in sync when doc changes
  useEffect(() => {
    setEditContent(doc?.content ?? "");
    setNoteVal(doc?.note ?? "");
    setEditMode(false);
    setNoteExpanded(false);
    setPdfTextLength(0);
  }, [doc?.id]);

  // Focus search input when opened
  useEffect(() => {
    if (searchOpen) setTimeout(() => searchInputRef.current?.focus(), 80);
    else setSearchQuery("");
  }, [searchOpen, setSearchQuery]);

  // ── Save content (debounced 400ms) ────────────────────────────────────────
  const saveContent = useCallback(
    (val: string) => {
      if (!doc) return;
      if (saveTimer.current !== undefined) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        updateDocument(doc.id, { content: val, wordCount: countWords(val), format: "text" });
      }, 400) as unknown as number;
    },
    [doc, updateDocument]
  );

  // ── Save note (debounced 600ms) ───────────────────────────────────────────
  const saveNote = useCallback(
    (val: string) => {
      if (!doc) return;
      if (noteSaveTimer.current !== undefined) window.clearTimeout(noteSaveTimer.current);
      noteSaveTimer.current = window.setTimeout(() => {
        updateDocument(doc.id, { note: val });
      }, 600) as unknown as number;
    },
    [doc, updateDocument]
  );

  const handleOcrComplete = useCallback((text: string) => {
    if (doc) {
      updateDocument(doc.id, {
        content: text,
        format: "text",
        wordCount: countWords(text),
      });
    }
  }, [doc, updateDocument]);

  const handlePdfLoadComplete = useCallback((len: number) => {
    setPdfTextLength(len);
  }, []);

  // ── Text selection → floating menu ───────────────────────────────────────
  const handleMouseUp = useCallback(() => {
    if (editMode || format === "video" || format === "image") return;
    if (ctxMenu) return; // don't interfere with context menu
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setFloatPos(null);
      setActiveSelection(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const text = sel.toString().trim();
    if (!text) { setFloatPos(null); setActiveSelection(null); return; }

    const rect = range.getBoundingClientRect();
    // For PDFs use span data attributes; for text/HTML use DOM traversal
    const pdfResult = format === "pdf" ? getPdfOffsets(range) : null;
    const { start, end } = pdfResult ?? getOffsets(range, readerRef.current);

    const selectionText = format === "pdf" ? text : text;

    setFloatPos({
      centerX: rect.left + rect.width / 2,
      topY: rect.top,
      text: selectionText,
      start,
      end,
      pdfRects: pdfResult?.pdfRects,
    });

    if (doc) setActiveSelection({ text: selectionText, start, end, documentId: doc.id });
  }, [editMode, doc, setActiveSelection, ctxMenu, format]);

  // ── Right-click → context code menu ──────────────────────────────────────
  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    if (editMode || format === "video" || format === "image") return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !activeProjectId) return;
    const text = sel.toString().trim();
    if (!text || !doc) return;

    e.preventDefault();
    setFloatPos(null);  // hide floating menu

    const range = sel.getRangeAt(0);
    const pdfResult = format === "pdf" ? getPdfOffsets(range) : null;
    const { start, end } = pdfResult ?? getOffsets(range, readerRef.current);

    const selectionText = format === "pdf" && doc
      ? doc.content.slice(start, end)
      : text;

    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      pos: { centerX: e.clientX, topY: e.clientY, text: selectionText, start, end, pdfRects: pdfResult?.pdfRects },
    });

    if (doc) setActiveSelection({ text: selectionText, start, end, documentId: doc.id });
  }, [editMode, format, doc, activeProjectId, setActiveSelection]);

  // ── Floating menu actions ────────────────────────────────────────────────
  const handleAssignCode = (pos: FloatingMenuPos) => { setCodePanelSel(pos); };

  const handleAddMemo = (pos: FloatingMenuPos) => {
    if (!doc || !activeProjectId) return;
    const existing = docSegments.find((s) => s.start === pos.start && s.end === pos.end);
    const targetSeg = existing ?? addSegment({
      documentId: doc.id,
      start: pos.start,
      end: pos.end,
      text: pos.text,
      codeIds: [],
      isHighlight: true,
      highlightColor: HIGHLIGHT_COLOR,
      pdfRects: pos.pdfRects,
    });
    window.getSelection()?.removeAllRanges();
    setActiveSegPopover({
      segmentId: targetSeg.id,
      x: pos.centerX,
      y: pos.topY + 12,
      autoFocusMemo: true,
      cleanupIfEmpty: !existing,
    });
  };

  const handleReaderClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (editMode) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
    const target = (e.target as HTMLElement).closest("[data-segment-id]") as HTMLElement | null;
    if (!target) return;
    const segId = target.getAttribute("data-segment-id");
    if (!segId) return;
    const rect = target.getBoundingClientRect();
    setFloatPos(null);
    setActiveSegPopover({
      segmentId: segId,
      x: rect.left + rect.width / 2,
      y: rect.bottom,
    });
  }, [editMode]);

  const handleAskAI = (pos: FloatingMenuPos) => {
    // Open chat with pre-filled question
    setChatOpen(true);
    void pos; // used by chat context
  };

  const handleFindSimilar = (pos: FloatingMenuPos) => {
    // Open the semantic panel pre-filled with the selected text; the panel's
    // search() embeds it on the fly and returns the closest segments.
    openSemanticSearch(pos.text);
  };

  const handleHighlight = (pos: FloatingMenuPos) => {
    if (!doc || !activeProjectId) return;
    addSegment({
      documentId: doc.id,
      start: pos.start,
      end: pos.end,
      text: pos.text,
      codeIds: [],
      isHighlight: true,
      highlightColor: HIGHLIGHT_COLOR,
      pdfRects: pos.pdfRects,
    });
    window.getSelection()?.removeAllRanges();
  };

  const handleSummarize = async (pos: FloatingMenuPos) => {
    if (!doc || !activeProjectId) return;

    setSummarizing(true);
    try {
      const { analyzeThematicCodes } = await import("@/lib/ai");
      const { useToastStore } = await import("@/store/toast.store");
      // Provider (cloud or local Ollama) is resolved from settings inside the call.
      const result = await analyzeThematicCodes(null, pos.text);
      const summary = result.codes.map((c) => `${c.name}: ${c.rationale}`).join("\n");
      if (!summary.trim()) {
        // Parsed OK but the model produced no codes — tell the user instead of
        // silently leaving an empty highlight.
        useToastStore.getState().push(t("ai.error.generic"), "error");
        return;
      }
      // Add as a highlight segment with the code summary as a margin memo.
      addSegment({
        documentId: doc.id,
        start: pos.start,
        end: pos.end,
        text: pos.text,
        codeIds: [],
        isHighlight: true,
        highlightColor: "#86efac",
        memo: summary,
        pdfRects: pos.pdfRects,
      });
    } catch (err) {
      console.error("Summarize failed:", err);
      const { useToastStore } = await import("@/store/toast.store");
      useToastStore.getState().push(t("ai.error.generic"), "error");
    } finally {
      setSummarizing(false);
      window.getSelection()?.removeAllRanges();
    }
  };

  const handleApplyCode = (code: { id: string; name: string; color: string }) => {
    if (!codePanelSel || !doc || !activeProjectId) return;
    addSegment({
      documentId: doc.id,
      start: codePanelSel.start,
      end: codePanelSel.end,
      text: codePanelSel.text,
      codeIds: [code.id],
      pdfRects: codePanelSel.pdfRects,
    });
    window.getSelection()?.removeAllRanges();
    setCodePanelSel(null);
  };

  const handleCreateAndApplyCode = (name: string) => {
    if (!activeProjectId) return;
    const newCode = createCode(activeProjectId, name);
    handleApplyCode(newCode);
  };

  // ── Global Custom Events (Shortcuts) ──────────────────────────────────────
  useEffect(() => {
    const handleOpenSearch = () => {
      if (!searchOpen) {
        setSearchOpen(true);
      } else {
        searchInputRef.current?.focus();
      }
    };

    const handleOpenCodeMenu = (e: Event) => {
      const customEvent = e as CustomEvent<{ x: number, y: number, pos: FloatingMenuPos }>;
      if (customEvent.detail) {
        setCtxMenu(customEvent.detail);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey)) {
        if (e.key === "z") {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
        } else if (e.key === "y") {
          e.preventDefault();
          redo();
        } else if (e.key === "+" || e.key === "=") {
          e.preventDefault();
          setTextScale(textScale + 0.1);
        } else if (e.key === "-") {
          e.preventDefault();
          setTextScale(textScale - 0.1);
        } else if (e.key === "0") {
          e.preventDefault();
          setTextScale(1);
        }
      }
    };

    window.addEventListener("open-local-search", handleOpenSearch);
    window.addEventListener("open-code-menu", handleOpenCodeMenu);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("open-local-search", handleOpenSearch);
      window.removeEventListener("open-code-menu", handleOpenCodeMenu);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [searchOpen, undo, redo, textScale, setTextScale]);

  // ── Context menu handlers ─────────────────────────────────────────────────
  const handleCtxSelect = (code: { id: string; name: string; color: string }) => {
    if (!ctxMenu || !doc || !activeProjectId) return;
    addSegment({
      documentId: doc.id,
      start: ctxMenu.pos.start,
      end: ctxMenu.pos.end,
      text: ctxMenu.pos.text,
      codeIds: [code.id],
      pdfRects: ctxMenu.pos.pdfRects,
    });
    window.getSelection()?.removeAllRanges();
    setCtxMenu(null);
  };

  const handleCtxCreate = (name: string) => {
    if (!ctxMenu || !activeProjectId) return;
    const newCode = createCode(activeProjectId, name);
    handleCtxSelect(newCode);
  };

  // ── File import ───────────────────────────────────────────────────────────
  const applyImport = useCallback(async (file: File, targetDocId?: string) => {
    setImporting(true);
    try {
      const imported = await importFile(file);
      const resolvedId = targetDocId ?? doc?.id;
      if (resolvedId) {
        updateDocument(resolvedId, {
          name: imported.name || file.name,
          content: imported.content,
          format: imported.format,
          wordCount: imported.wordCount,
        });
        if (imported.format === "text") setEditContent(imported.content);
      }
    } catch (err) {
      console.error("Import failed:", err);
    } finally {
      setImporting(false);
    }
  }, [doc, updateDocument]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!doc && activeProjectId) {
      const cat = getFileCategory(file);
      const docType = cat === "video" ? "video" : cat === "image" ? "image" : "document";
      const newDoc = createDocument(activeProjectId, file.name.replace(/\.[^.]+$/, ""), docType);
      setActiveDocument(newDoc.id);
      await applyImport(file, newDoc.id);
    } else {
      await applyImport(file);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // ─────────────────────────────────────────────────────────────────────────
  // SETTINGS / ANALYSIS VIEW
  // ─────────────────────────────────────────────────────────────────────────
  if (activeView === "settings") return <SettingsPage />;
  if (activeView === "analysis" || activeView === "dashboard") return <AnalysisPage />;
  if (activeView === "reflexivity") return <ReflexivityPage />;
  if (activeView === "conceptMap") return <ConceptMapBoard />;
  if (activeView === "memos") return <MemosPage />;

  // ─────────────────────────────────────────────────────────────────────────
  // CODE FILTER / RETRIEVAL VIEW
  // ─────────────────────────────────────────────────────────────────────────
  if (activeCodeFilters.length > 0) {
    const filteredSegments = segments.filter((s) => {
      if (s.projectId !== activeProjectId) return false;
      if (filterLogic === "AND") {
        return activeCodeFilters.every((fid) => s.codeIds.includes(fid));
      } else {
        return activeCodeFilters.some((fid) => s.codeIds.includes(fid));
      }
    });

    return (
      <RetrievalView
        codeIds={activeCodeFilters}
        filterLogic={filterLogic}
        codes={projectCodes}
        segments={filteredSegments}
        documents={documents}
        onClose={() => clearCodeFilters()}
        onSelectDoc={(docId) => {
          clearCodeFilters();
          setActiveDocument(docId);
        }}
        onToggleFilter={toggleCodeFilter}
        onSetLogic={setFilterLogic}
      />
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // EMPTY STATE / DATABASE VIEW
  // ─────────────────────────────────────────────────────────────────────────
  if (!doc) {
    if (documents.filter(d => d.projectId === activeProjectId).length > 0 && activeProjectId) {
      return (
        <div
          className="flex h-full flex-col overflow-hidden relative"
          style={{ background: "var(--bg-primary)" }}
        >
          <DatabaseView />
        </div>
      );
    }

    return (
      <EmptyState
        isDragOver={isDragOver}
        hasProject={!!activeProjectId}
        onDragEnter={() => {}} // Controlled by App.tsx
        onDragLeave={() => {}} // Controlled by App.tsx
        onDrop={() => {}}      // Controlled by App.tsx
      />
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // MAIN RENDER
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div
      className="flex h-full flex-col overflow-hidden relative"
      style={{ background: "var(--bg-primary)" }}
    >
      {/* ── Header ── */}
      <DocHeader
        doc={doc}
        wordCount={countWords(doc.content)}
        segmentCount={docSegments.length}
        editMode={editMode}
        importing={importing}
        searchOpen={searchOpen}
        chatOpen={chatOpen}
        summarizing={summarizing}
        showLineNumbers={showLineNumbers}
        splitView={splitView}
        notesOpen={notesOpen}
        notesCount={docSegments.filter((s) => s.memo?.trim()).length}
        onToggleNotes={() => setNotesOpen((v) => !v)}
        onToggleSplitView={toggleSplitView}
        onToggleEdit={() => {
          if (editMode) {
            updateDocument(doc.id, { content: editContent, wordCount: countWords(editContent), format: "text" });
          } else {
            setEditContent(doc.content);
          }
          setEditMode((m) => !m);
          setFloatPos(null);
          setCodePanelSel(null);
        }}
        onImport={() => fileInputRef.current?.click()}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onToggleChat={() => setChatOpen(!chatOpen)}
        onToggleLineNumbers={toggleLineNumbers}
        onUndo={undo}
        onRedo={redo}
        textScale={textScale}
        onZoomIn={() => setTextScale(textScale + 0.1)}
        onZoomOut={() => setTextScale(textScale - 0.1)}
      />

      {/* ── Search bar ── */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.15, ease: [0.2, 0, 0, 1] }}
            className="overflow-hidden flex-shrink-0"
          >
            <div
              className="flex items-center gap-2 px-4 py-2 border-b"
              style={{ borderColor: "var(--border-subtle)", background: "var(--bg-secondary)" }}
            >
              <Search className="h-3.5 w-3.5 flex-shrink-0" style={{ color: "var(--text-muted)" }} />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape") setSearchOpen(false); }}
                placeholder={t('center.searchRegexHint')}
                className="flex-1 text-[13px] bg-transparent outline-none"
                style={{ color: "var(--text-primary)" }}
              />
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => setMatchCase((v) => !v)}
                  className="flex-shrink-0 h-5 px-1.5 rounded text-[11px] font-mono transition-colors"
                  style={{
                    background: matchCase ? "var(--accent-border)" : "var(--surface)",
                    color: matchCase ? "var(--accent)" : "var(--text-muted)",
                    border: "1px solid var(--border)",
                  }}
                  title={t('center.matchCase')}
                >
                  Aa
                </button>
                <button
                  onClick={() => setWholeWord((v) => !v)}
                  className="flex-shrink-0 h-5 px-1.5 rounded text-[11px] font-mono transition-colors"
                  style={{
                    background: wholeWord ? "var(--accent-border)" : "var(--surface)",
                    color: wholeWord ? "var(--accent)" : "var(--text-muted)",
                    border: "1px solid var(--border)",
                  }}
                  title={t('center.wholeWord')}
                >
                  \b
                </button>
                <button
                  onClick={() => setUseRegex((v) => !v)}
                  className="flex-shrink-0 h-5 px-1.5 rounded text-[11px] font-mono transition-colors"
                  style={{
                    background: useRegex ? "var(--accent-border)" : "var(--surface)",
                    color: useRegex ? "var(--accent)" : "var(--text-muted)",
                    border: "1px solid var(--border)",
                  }}
                  title={t('center.regex')}
                >
                  .*
                </button>
              </div>
              {searchQuery && autoCodeMatches.length > 0 && (
                <button
                  onClick={() => setIsAutoCoding(true)}
                  className="flex-shrink-0 h-5 px-2 rounded text-[11px] font-medium transition-colors"
                  style={{
                    background: "var(--accent)",
                    color: "white",
                  }}
                  title={t('center.applyCodeToAll')}
                >
                  {t('center.applyCodeToCount').replace('{count}', autoCodeMatches.length.toString())}
                </button>
              )}
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  style={{ color: "var(--text-muted)" }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_EXTENSIONS}
        className="hidden"
        onChange={handleFileChange}
      />

      {/* ── Code assign panel ── */}
      <AnimatePresence>
        {codePanelSel && (
          <CodeAssignPanel
            key="code-panel"
            selectionText={codePanelSel.text}
            codes={projectCodes}
            onApply={handleApplyCode}
            onCreate={handleCreateAndApplyCode}
            onClose={() => setCodePanelSel(null)}
          />
        )}
      </AnimatePresence>

      {/* ── Auto code assign panel ── */}
      <AnimatePresence>
        {isAutoCoding && autoCodeMatches.length > 0 && doc && activeProjectId && (
          <CodeAssignPanel
            key="autocode-panel"
            selectionText={t('center.assignCodeToCount').replace('{count}', autoCodeMatches.length.toString())}
            codes={projectCodes}
            onApply={(code) => {
              addSegments(autoCodeMatches.map(m => ({
                documentId: doc.id,
                start: m.start,
                end: m.end,
                text: m.text,
                codeIds: [code.id]
              })));
              setIsAutoCoding(false);
              setSearchOpen(false);
            }}
            onCreate={(name) => {
              const newCode = createCode(activeProjectId, name);
              addSegments(autoCodeMatches.map(m => ({
                documentId: doc.id,
                start: m.start,
                end: m.end,
                text: m.text,
                codeIds: [newCode.id]
              })));
              setIsAutoCoding(false);
              setSearchOpen(false);
            }}
            onClose={() => setIsAutoCoding(false)}
          />
        )}
      </AnimatePresence>

      {/* ── Document note ── */}
      {format !== "video" && format !== "image" && (
        <AnimatePresence>
          {noteExpanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.15, ease: [0.2, 0, 0, 1] }}
              className="overflow-hidden flex-shrink-0"
            >
              <div
                className="px-8 pt-3 pb-2 border-b"
                style={{ borderColor: "var(--border-subtle)", background: "var(--bg-secondary)" }}
              >
                <p
                  className="text-[10px] font-semibold uppercase tracking-widest mb-1.5"
                  style={{ color: "var(--text-muted)" }}
                >
                  {t('center.docNote')}
                </p>
                <textarea
                  value={noteVal}
                  onChange={(e) => {
                    setNoteVal(e.target.value);
                    saveNote(e.target.value);
                  }}
                  placeholder={t('center.addNoteHint')}
                  rows={3}
                  className="w-full bg-transparent outline-none resize-none text-[13px] leading-relaxed"
                  style={{ color: "var(--text-primary)" }}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* ── Note toggle button (bottom edge of header area) ── */}
      {format !== "video" && format !== "image" && (
        <button
          onClick={() => setNoteExpanded((v) => !v)}
          className="flex items-center gap-1 px-4 py-1 border-b text-[10px] transition-colors w-full text-left flex-shrink-0"
          style={{
            borderColor: "var(--border-subtle)",
            background: "var(--bg-secondary)",
            color: doc.note ? "var(--text-secondary)" : "var(--text-disabled)",
          }}
        >
          <StickyNote className="h-3 w-3 flex-shrink-0" />
          <span className="flex-1 truncate">
            {doc.note ? doc.note.slice(0, 60) + (doc.note.length > 60 ? "…" : "") : t('center.addNote')}
          </span>
          <ChevronDown
            className="h-3 w-3 flex-shrink-0 transition-transform"
            style={{ transform: noteExpanded ? "rotate(180deg)" : "rotate(0deg)" }}
          />
        </button>
      )}

      {/* ── Content area ── */}
      <div className="flex-1 flex overflow-hidden relative">
        {doc.type === "video" || format === "video" || doc.mediaType === "audio" || doc.mediaType === "video" ? (
          <MediaWorkspace doc={doc} />
        ) : doc.type === "image" || format === "image" || doc.mediaType === "image" ? (
          <ImageWorkspace doc={doc} />
        ) : (
          <>
            {/* LEFT PANE (Main Content) */}
            <div className="flex-1 flex flex-col overflow-hidden relative border-r border-[var(--border-subtle)]">
              {/* TEXT / HTML / PDF */}
              <div
                className="flex-1 overflow-y-auto doc-reader relative"
                ref={readerRef}
                onMouseUp={handleMouseUp}
                onClick={handleReaderClick}
                onContextMenu={handleContextMenu}
              >
                {editMode ? (
                  <textarea
                    autoFocus
                    value={editContent}
                    onChange={(e) => {
                      setEditContent(e.target.value);
                      saveContent(e.target.value);
                    }}
                    placeholder={t('welcome.startReading')}
                    className={PROSE_CLASS}
                    style={{
                      ...PROSE_STYLE,
                      display: "block",
                      resize: "none",
                      width: "100%",
                      height: "100%",
                      minHeight: "100%",
                      background: "transparent",
                      border: "none",
                      outline: "none",
                      caretColor: "var(--accent)",
                      fontFamily: '"Inter", system-ui, sans-serif',
                      fontSize: `${14 * textScale}px`,
                      lineHeight: "1.75",
                    }}
                    spellCheck={false}
                  />
                ) : (
                  <div className="flex w-full min-h-full" style={{ transform: `scale(${textScale})`, transformOrigin: "top left", width: `${100 / textScale}%` }}>
                    {showLineNumbers && format === "text" && (
                      <LineNumbers content={doc.content} every={5} />
                    )}

                    <CodingStripes
                      segments={docSegments}
                      codes={codes}
                      contentLength={format === "pdf" ? pdfTextLength : doc.content.length}
                      containerHeight={readerHeight}
                      containerRef={readerContainerRef}
                      onStripeClick={(segId, rect) => {
                        setFloatPos(null);
                        setActiveSegPopover({
                          segmentId: segId,
                          x: rect.right + 120,
                          y: rect.top,
                        });
                      }}
                    />

                    <div
                      className="flex-1 min-w-0"
                      ref={(el) => {
                        (readerContainerRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
                        // Avoid loop: only update if genuinely different and significant
                        if (el && Math.abs(el.scrollHeight - readerHeight) > 5) {
                          // Defer state update to next tick to avoid setting state during commit of the same component
                          requestAnimationFrame(() => setReaderHeight(el.scrollHeight));
                        }
                      }}
                    >
                      {format === "pdf" ? (
                        <div className="p-4">
                          <PdfRenderer
                            base64={doc.content}
                            onLoadComplete={handlePdfLoadComplete}
                            onOcrComplete={handleOcrComplete}
                            segments={docSegments}
                            codes={projectCodes}
                          />
                        </div>
                      ) : (
                        <SearchHighlighter
                          content={doc.content}
                          segments={docSegments}
                          codes={projectCodes}
                          searchQuery={searchOpen ? searchQuery : ""}
                          useRegex={useRegex}
                          matchCase={matchCase}
                          wholeWord={wholeWord}
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Notes panel — toggle-able right-side drawer */}
              {!splitView && (
                <NotesPanel
                  open={notesOpen}
                  segments={docSegments}
                  codes={projectCodes}
                  onUpdateMemo={updateSegmentMemo}
                  onClose={() => setNotesOpen(false)}
                />
              )}
            </div>

            {/* RIGHT PANE (Split View) */}
            {splitView && (
              <div className="flex-1 flex flex-col overflow-hidden relative bg-[var(--bg-secondary)]">
                <div className="sticky top-0 z-10 p-2 border-b border-[var(--border-subtle)] bg-[var(--surface)] text-[11px] font-bold text-[var(--text-muted)] tracking-widest uppercase flex items-center justify-center">
                  {t('center.comparisonPanel')}
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar relative">
                  {format === "text" && !editMode && (
                    <div className={PROSE_CLASS} style={{ ...PROSE_STYLE, paddingBottom: "30vh" }}>
                      <SearchHighlighter
                        content={doc.content}
                        segments={docSegments}
                        codes={projectCodes}
                        searchQuery={searchOpen ? searchQuery : ""}
                        useRegex={useRegex}
                        matchCase={matchCase}
                        wholeWord={wholeWord}
                      />
                    </div>
                  )}
                  {format !== "text" && (
                    <div className="h-full flex items-center justify-center text-[11px] text-[var(--text-muted)] uppercase tracking-widest p-8 text-center leading-relaxed">
                      {t('center.comparisonNotSupported')}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Floating selection menu ── */}
      <FloatingMenu
        pos={floatPos}
        onAssignCode={handleAssignCode}
        onAddMemo={handleAddMemo}
        onAskAI={handleAskAI}
        onHighlight={handleHighlight}
        onSummarize={(pos) => void handleSummarize(pos)}
        onFindSimilar={handleFindSimilar}
        onDismiss={() => setFloatPos(null)}
      />

      {/* ── Inline segment popover (uncoding + segment memo) ── */}
      <AnimatePresence>
        {activeSegPopover && (() => {
          const activeSeg = docSegments.find((s) => s.id === activeSegPopover.segmentId);
          if (!activeSeg) return null;
          return (
            <SegmentPopover
              key={activeSeg.id}
              segment={activeSeg}
              codes={projectCodes}
              x={activeSegPopover.x}
              y={activeSegPopover.y}
              autoFocusMemo={activeSegPopover.autoFocusMemo}
              onRemoveCode={removeSegmentCode}
              onAddCode={addCodeToSegment}
              onCreateAndAddCode={(segId, name) => {
                if (!activeProjectId || !name.trim()) return;
                const created = createCode(activeProjectId, name.trim());
                addCodeToSegment(segId, created.id);
              }}
              onSaveMemo={updateSegmentMemo}
              onSetWeight={setSegmentWeight}
              onDeleteSegment={deleteSegment}
              onClose={() => {
                if (activeSegPopover.cleanupIfEmpty) {
                  const latest = useProjectStore.getState().segments.find((s) => s.id === activeSeg.id);
                  if (latest && latest.codeIds.length === 0 && !latest.memo?.trim()) {
                    deleteSegment(latest.id);
                  }
                }
                setActiveSegPopover(null);
              }}
            />
          );
        })()}
      </AnimatePresence>

      {/* ── Right-click context code menu ── */}
      <AnimatePresence>
        {ctxMenu && (
          <ContextCodeMenu
            key="ctx-menu"
            x={ctxMenu.x}
            y={ctxMenu.y}
            codes={projectCodes}
            selectedText={ctxMenu.pos.text}
            onSelect={handleCtxSelect}
            onCreate={handleCtxCreate}
            onClose={() => setCtxMenu(null)}
          />
        )}
      </AnimatePresence>



      {/* Overlays */}
      <AnimatePresence>
        {importing && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex items-center justify-center z-50"
            style={{ background: "rgba(0,0,0,0.4)" }}
          >
            <div
              className="rounded-[var(--radius-md)] border px-6 py-5 flex items-center gap-3"
              style={{ background: "var(--bg-secondary)", borderColor: "var(--border)" }}
            >
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                className="h-5 w-5 rounded-full border-2 border-t-transparent"
                style={{ borderColor: "var(--accent)", borderTopColor: "transparent" }}
              />
              <span className="text-sm" style={{ color: "var(--text-primary)" }}>
                Importing file…
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {summarizing && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="absolute bottom-16 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-[var(--radius-md)] border px-4 py-2.5 z-50"
            style={{ background: "var(--bg-secondary)", borderColor: "var(--border)", boxShadow: "var(--float-shadow)" }}
          >
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
              className="h-3.5 w-3.5 rounded-full border-2 border-t-transparent"
              style={{ borderColor: "var(--accent)", borderTopColor: "transparent" }}
            />
            <span className="text-[12px]" style={{ color: "var(--text-secondary)" }}>
              {t('center.summarizing')}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Retrieval View ───────────────────────────────────────────────────────────

const feedContainerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.06 },
  },
};

const feedCardVariants = {
  hidden: { opacity: 0, y: 12 },
  show: {
    opacity: 1,
    y: 0,
    transition: { type: "spring" as const, stiffness: 400, damping: 30 },
  },
};

function RetrievalView({
  codeIds,
  filterLogic,
  codes,
  segments,
  documents,
  onClose,
  onSelectDoc,
  onToggleFilter,
  onSetLogic,
}: {
  codeIds: string[];
  filterLogic: "AND" | "OR";
  codes: import("@/types").Code[];
  segments: import("@/types").Segment[];
  documents: import("@/types").Document[];
  onClose: () => void;
  onSelectDoc: (docId: string) => void;
  onToggleFilter: (id: string) => void;
  onSetLogic: (logic: "AND" | "OR") => void;
}) {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const filteredCodes = codes.filter((c) => codeIds.includes(c.id));

  const formatDate = (ts: number) => {
    const d = new Date(ts);
    return d.toLocaleDateString(language, { day: "numeric", month: "short", year: "numeric" });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden" style={{ background: "var(--bg-primary)" }}>
      {/* Header */}
      <div
        className="flex items-center gap-3 px-6 py-3 border-b flex-shrink-0"
        style={{ borderColor: "var(--border-subtle)", background: "var(--bg-secondary)" }}
      >
        <button
          onClick={onClose}
          className="flex items-center gap-1.5 text-[12px] font-medium transition-colors rounded-md px-2 py-1 hover:bg-[var(--surface-hover)]"
          style={{ color: "var(--text-muted)" }}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {t('common.back')}
        </button>

        <div className="h-4 w-px mx-1" style={{ background: "var(--border)" }} />

        <div className="flex-1 flex items-center gap-2 overflow-x-auto no-scrollbar">
          {filteredCodes.map((c) => (
            <div
              key={c.id}
              className="group flex items-center gap-1.5 px-2 py-1 rounded-full border flex-shrink-0 transition-colors hover:bg-[var(--surface-hover)] cursor-pointer"
              style={{ background: `${c.color}15`, borderColor: `${c.color}30` }}
              onClick={() => onToggleFilter(c.id)}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
              <span className="text-[11px] font-medium" style={{ color: "var(--text-primary)" }}>{c.name}</span>
              <X className="h-2.5 w-2.5 opacity-0 group-hover:opacity-100 transition-opacity" style={{ color: "var(--text-muted)" }} />
            </div>
          ))}
          {filteredCodes.length > 1 && (
            <div className="flex items-center rounded-lg border p-0.5 ml-2 flex-shrink-0" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
              <button
                onClick={() => onSetLogic("AND")}
                className={cn(
                  "px-2 py-0.5 text-[10px] font-bold rounded-[var(--radius-sm)] transition-all",
                  filterLogic === "AND" ? "bg-[var(--accent)] text-white shadow-sm" : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                )}
              >
                {t('common.and')}
              </button>
              <button
                onClick={() => onSetLogic("OR")}
                className={cn(
                  "px-2 py-0.5 text-[10px] font-bold rounded-[var(--radius-sm)] transition-all",
                  filterLogic === "OR" ? "bg-[var(--accent)] text-white shadow-sm" : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                )}
              >
                {t('common.or')}
              </button>
            </div>
          )}
        </div>

        <span
          className="text-[11px] tabular-nums rounded-full px-2.5 py-0.5 flex-shrink-0"
          style={{
            color: "var(--text-muted)",
            background: "var(--surface)",
            border: "1px solid var(--border)",
          }}
        >
          {segments.length} {t("analysis.segments")}
        </span>
      </div>

      {/* Feed */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {segments.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3">
            <div
              className="h-12 w-12 rounded-xl flex items-center justify-center"
              style={{ background: "var(--surface)" }}
            >
              <FileText className="h-5 w-5" style={{ color: "var(--text-muted)" }} />
            </div>
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              {t("retrieval.noSegs")}
            </p>
          </div>
        ) : (
          <motion.div
            variants={feedContainerVariants}
            initial="hidden"
            animate="show"
            className="space-y-4"
          >
            {segments.map((seg) => {
              const doc = documents.find((d) => d.id === seg.documentId);
              const segCodes = codes.filter((c) => seg.codeIds.includes(c.id));

              return (
                <motion.article
                  key={seg.id}
                  variants={feedCardVariants}
                  className="rounded-lg border p-5 cursor-pointer transition-all group"
                  style={{
                    background: "var(--bg-secondary)",
                    borderColor: "var(--border)",
                  }}
                  whileHover={{
                    y: -2,
                    boxShadow: "0 4px 20px rgba(0,0,0,0.08)",
                  }}
                  onClick={() => { if (doc) onSelectDoc(doc.id); }}
                >
                  {/* Card Header */}
                  <div className="flex items-center gap-2 mb-3">
                    <FileText className="h-3.5 w-3.5 flex-shrink-0" style={{ color: "var(--text-muted)" }} />
                    <span className="text-[12px] font-medium truncate" style={{ color: "var(--text-muted)" }}>
                      {doc?.name ?? t("retrieval.unknown")}
                    </span>
                    <span className="text-[10px]" style={{ color: "var(--text-disabled)" }}>·</span>
                    <span className="text-[10px] flex-shrink-0" style={{ color: "var(--text-disabled)" }}>
                      {formatDate(seg.createdAt)}
                    </span>
                  </div>

                  {/* Card Body — Quoted text */}
                  <div
                    className="pl-4 mb-3"
                    style={{ borderLeft: `3px solid ${filteredCodes[0]?.color ?? "var(--border)"}60` }}
                  >
                    <p
                      className="text-[13px] leading-relaxed"
                      style={{
                        color: "var(--text-primary)",
                        fontFamily: '"Georgia", "Times New Roman", serif',
                      }}
                    >
                      &quot;{seg.text}&quot;
                    </p>
                  </div>

                  {/* Memo */}
                  {
                    seg.memo && (
                      <p
                        className="text-[11px] italic mb-3 pl-4"
                        style={{ color: "var(--text-muted)" }}
                      >
                        💬 {seg.memo}
                      </p>
                    )
                  }

                  {/* Card Footer — Code badges */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {segCodes.map((c) => (
                      <span
                        key={c.id}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          background: `${c.color}15`,
                          color: c.color,
                          border: `1px solid ${c.color}30`,
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ background: c.color }}
                        />
                        {c.name}
                      </span>
                    ))}
                  </div>
                </motion.article>
              );
            })}
          </motion.div>
        )}
      </div>
    </div >
  );
}

// ─── Doc header ───────────────────────────────────────────────────────────────

function DocHeader({
  doc,
  wordCount,
  segmentCount,
  editMode,
  importing,
  searchOpen,
  chatOpen,
  summarizing,
  showLineNumbers,
  splitView,
  notesOpen,
  notesCount,
  onToggleNotes,
  onToggleEdit,
  onImport,
  onToggleSearch,
  onToggleChat,
  onToggleLineNumbers,
  onToggleSplitView,
  onUndo,
  onRedo,
  textScale,
  onZoomIn,
  onZoomOut,
}: {
  doc: import("@/types").Document;
  wordCount: number;
  segmentCount: number;
  editMode: boolean;
  importing: boolean;
  searchOpen: boolean;
  chatOpen: boolean;
  summarizing: boolean;
  showLineNumbers: boolean;
  splitView: boolean;
  notesOpen: boolean;
  notesCount: number;
  onToggleNotes: () => void;
  onToggleEdit: () => void;
  onImport: () => void;
  onToggleSearch: () => void;
  onToggleChat: () => void;
  onToggleLineNumbers: () => void;
  onToggleSplitView: () => void;
  onUndo: () => void;
  onRedo: () => void;
  textScale: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
}) {
  const t = useT();
  const [contextOpen, setContextOpen] = useState(false);

  return (
    <div
      className="flex items-center justify-between px-4 py-2 border-b flex-shrink-0 z-10"
      style={{
        borderColor: "var(--border-subtle)",
        background: "var(--bg-primary)",
      }}
    >
      <div className="flex items-center gap-3 min-w-0 pr-4 flex-1">
        <Tooltip content={doc.name} side="bottom">
          <h2
            className="text-[13px] font-semibold tracking-wide truncate max-w-[300px]"
            style={{ color: "var(--text-primary)" }}
          >
            {doc.name}
          </h2>
        </Tooltip>

        {/* Stats */}
        <div className="flex items-center gap-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
          {wordCount > 0 && <span>{wordCount.toLocaleString()} {t("center.words")}</span>}
          {segmentCount > 0 && (
            <>
              <span style={{ color: "var(--border)" }}>·</span>
              <span>{segmentCount} {t("center.coded")}</span>
            </>
          )}
          {doc.format && doc.format !== "text" && (
            <>
              <span style={{ color: "var(--border)" }}>·</span>
              <span className="uppercase font-semibold" style={{ color: "var(--text-disabled)" }}>
                {doc.format}
              </span>
            </>
          )}
          {summarizing && (
            <span style={{ color: "var(--code-8)" }}>AI…</span>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 min-w-max flex-shrink-0">
        <Tooltip content="Participant Context" side="bottom">
          <Button size="icon" variant="ghost" className="h-6 w-6 text-[var(--accent)]" onClick={() => setContextOpen(true)}>
            <UserCircle className="h-4 w-4" />
          </Button>
        </Tooltip>
        
        <div className="w-px h-4 mx-1.5" style={{ background: "var(--border)" }} />
        {/* Search toggle */}
        <Button
          size="sm"
          variant={searchOpen ? "primary" : "ghost"}
          className="h-6 gap-1 text-[11px]"
          onClick={onToggleSearch}
        >
          <Search className="h-3 w-3" />
        </Button>

        {/* Chat toggle */}
        <Button
          size="sm"
          variant={chatOpen ? "primary" : "ghost"}
          className="h-6 gap-1 text-[11px]"
          onClick={onToggleChat}
          title={t('chat.title')}
        >
          <MessageSquare className="h-3 w-3" />
        </Button>

        <Button
          size="sm"
          variant="ghost"
          className="h-6 gap-1 text-[11px]"
          onClick={onImport}
          loading={importing}
        >
          <Upload className="h-3 w-3" />
          {t("center.import")}
        </Button>

        {/* Line numbers toggle */}
        {doc.format !== "pdf" && doc.format !== "video" && doc.format !== "image" && (
          <Button
            size="sm"
            variant={showLineNumbers ? "primary" : "ghost"}
            className="h-6 gap-1 text-[11px]"
            onClick={onToggleLineNumbers}
            title={t("center.lineNumbers")}
          >
            <List className="h-3 w-3" />
          </Button>
        )}

        {/* Notes panel toggle */}
        {notesCount > 0 && !splitView && (
          <Button
            size="sm"
            variant={notesOpen ? "primary" : "ghost"}
            className="h-6 gap-1 text-[11px]"
            onClick={onToggleNotes}
            title={t("center.notes")}
          >
            <StickyNote className="h-3 w-3" />
            {notesCount}
          </Button>
        )}

        {/* Split view toggle */}
        <Button
          size="sm"
          variant={splitView ? "primary" : "ghost"}
          className="h-6 gap-1 text-[11px]"
          onClick={onToggleSplitView}
          title={t("center.splitView")}
        >
          <Columns className="h-3 w-3" />
        </Button>

        {doc.format !== "pdf" && doc.format !== "video" && doc.format !== "image" && (
          <Button
            size="sm"
            variant={editMode ? "primary" : "ghost"}
            className="h-6 gap-1 text-[11px]"
            onClick={onToggleEdit}
            title={editMode ? t("center.lock") : t("center.unlock")}
          >
            {editMode ? (
              <Unlock className="h-3 w-3" />
            ) : (
              <Lock className="h-3 w-3" />
            )}
          </Button>
        )}

        <div className="w-px h-4 mx-1" style={{ background: "var(--border)" }} />

        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            className="h-6 w-6 p-0"
            onClick={onUndo}
            title={t('common.undo') || "Undo (Cmd+Z)"}
          >
            <RotateCcw className="h-3 w-3" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-6 w-6 p-0"
            onClick={onRedo}
            title={t('common.redo') || "Redo (Cmd+Shift+Z)"}
          >
            <RotateCw className="h-3 w-3" />
          </Button>
        </div>

        <div className="w-px h-4 mx-1" style={{ background: "var(--border)" }} />

        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            className="h-6 w-6 p-0"
            onClick={onZoomOut}
            title={t('center.zoomOut') || "Zoom Out (Cmd+-)"}
          >
            <ZoomOut className="h-3 w-3" />
          </Button>
          <span className="text-[10px] tabular-nums w-8 text-center" style={{ color: "var(--text-muted)" }}>
            {Math.round(textScale * 100)}%
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="h-6 w-6 p-0"
            onClick={onZoomIn}
            title={t('center.zoomIn') || "Zoom In (Cmd+=)"}
          >
            <ZoomIn className="h-3 w-3" />
          </Button>
        </div>
      </div>

      <DocumentContextDrawer open={contextOpen} onClose={() => setContextOpen(false)} documentId={doc.id} />
    </div>
  );
}

// ─── Empty state ─────────────────────────────────────────────────────────────

function EmptyState({
  onDrop,
  onDragEnter,
  onDragLeave,
  isDragOver,
  hasProject,
}: {
  onDrop: (e: React.DragEvent) => void;
  onDragEnter: () => void;
  onDragLeave: () => void;
  isDragOver: boolean;
  hasProject: boolean;
}) {
  const t = useT();
  return (
    <div
      className="flex h-full flex-col items-center justify-center gap-0 text-center p-8 transition-colors"
      style={{
        background: isDragOver ? "var(--accent-subtle)" : "var(--bg-primary)",
        outline: isDragOver ? "2px dashed var(--accent)" : "none",
        outlineOffset: "-2px",
      }}
      onDragOver={(e) => { e.preventDefault(); onDragEnter(); }}
      onDragEnter={() => onDragEnter()}
      onDragLeave={() => onDragLeave()}
      onDrop={onDrop}
    >
      {isDragOver ? (
        <motion.div
          key="drag-over"
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="flex flex-col items-center gap-4"
        >
          <div className="h-16 w-16 rounded-2xl flex items-center justify-center" style={{ background: "var(--accent-border)" }}>
            <Upload className="h-7 w-7" style={{ color: "var(--accent)" }} />
          </div>
          <p className="text-sm font-medium" style={{ color: "var(--accent)" }}>
            {hasProject ? t("center.importHint") : t("center.selectProjectFirst")}
          </p>
        </motion.div>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col items-center gap-5 text-center"
        >
          <div className="space-y-2 flex flex-col items-center">
            <p className="text-base font-medium" style={{ color: "var(--text-secondary)" }}>
              {t('welcome.startReading')}
            </p>
            <p className="text-sm leading-relaxed max-w-[260px]" style={{ color: "var(--text-muted)" }}>
              {t('welcome.selectDoc')}
            </p>
          </div>

          <div
            className="flex items-center gap-2 text-[11px] px-3 py-2 rounded-[var(--radius-md)] border border-dashed mt-2"
            style={{ borderColor: "var(--border)", color: "var(--text-disabled)" }}
          >
            <Upload className="h-3.5 w-3.5" />
            {t("center.import")}
          </div>
        </motion.div>
      )}
    </div>
  );
}

// ─── Offset calculation ───────────────────────────────────────────────────────
// Uses Range.toString() to count plain-text characters from the container start
// to the selection boundaries — works correctly even when the content is split
// into multiple DOM nodes by SearchHighlighter or any other renderer.

function getOffsets(range: Range, container: HTMLElement | null): { start: number; end: number } {
  if (!container) return { start: 0, end: 0 };
  try {
    const pre = range.cloneRange();
    pre.selectNodeContents(container);
    pre.setEnd(range.startContainer, range.startOffset);
    const start = pre.toString().length;
    const end = start + range.toString().length;
    return { start, end };
  } catch {
    return { start: 0, end: 0 };
  }
}

/** For PDF format: read character offsets from data-char-start/end attributes on text layer spans,
 *  and also collect PDF page-space bounding boxes for stable bbox-based highlight rendering. */
function getPdfOffsets(range: Range): { start: number; end: number; pdfRects: import("@/types").PdfRect[] } {
  /** Find the nearest text-layer ancestor of a node */
  function findTextLayer(node: Node): Element | null {
    let el: Element | null = node.nodeType === Node.TEXT_NODE ? node.parentElement : node as Element;
    while (el && !el.hasAttribute("data-pdf-text-layer")) {
      el = el.parentElement;
    }
    return el;
  }

  function resolveOffset(node: Node, localOffset: number): number {
    if (node.nodeType === Node.TEXT_NODE) {
      // Text node inside a span — localOffset is char position within the text
      let el: Element | null = node.parentElement;
      while (el && !el.hasAttribute("data-char-start")) {
        el = el.parentElement;
      }
      if (!el) return 0;
      return parseInt(el.getAttribute("data-char-start") ?? "0", 10) + localOffset;
    }
    // Element node — localOffset is child node index, not char position.
    // This happens when selection boundary lands on the text layer div itself
    // or on a container element rather than inside a text node.
    const container = node as Element;
    const children = Array.from(container.childNodes);

    if (localOffset >= children.length) {
      // Past the last child → end of last span with offset data
      const spans = container.querySelectorAll<HTMLElement>("span[data-char-end]");
      if (spans.length > 0) {
        const last = spans[spans.length - 1];
        return parseInt(last.getAttribute("data-char-end") ?? "0", 10);
      }
      return 0;
    }

    // Identify which span corresponds to the child node index 'localOffset'
    const targetNode = children[localOffset];
    if (targetNode.nodeType === Node.ELEMENT_NODE) {
      const targetEl = targetNode as HTMLElement;
      if (targetEl.hasAttribute("data-char-start")) {
        return parseInt(targetEl.getAttribute("data-char-start") ?? "0", 10);
      }
      // If it's not a span with data, it might be an overlay; find the next span
      for (let i = localOffset; i < children.length; i++) {
        const n = children[i];
        if (n.nodeType === Node.ELEMENT_NODE && (n as HTMLElement).hasAttribute("data-char-start")) {
          return parseInt((n as HTMLElement).getAttribute("data-char-start") ?? "0", 10);
        }
      }
    }

    // Fallback: walk up to find a span with offset data
    let parent: Element | null = container;
    while (parent && !parent.hasAttribute("data-char-start")) {
      parent = parent.parentElement;
    }
    if (!parent) return 0;
    return parseInt(parent.getAttribute("data-char-start") ?? "0", 10) + localOffset;
  }

  try {
    let start = resolveOffset(range.startContainer, range.startOffset);
    let end = resolveOffset(range.endContainer, range.endOffset);

    // Handle cross-page selections: if start and end are in different text layers
    // and one resolved to 0 (fallback), try to use the other page's last/first span
    const startLayer = findTextLayer(range.startContainer);
    const endLayer = findTextLayer(range.endContainer);
    if (startLayer && endLayer && startLayer !== endLayer) {
      // Selection spans multiple pages — resolve each within its own text layer
      if (start === 0 && startLayer) {
        const firstSpan = startLayer.querySelector<HTMLElement>("span[data-char-start]");
        if (firstSpan) start = parseInt(firstSpan.getAttribute("data-char-start") ?? "0", 10);
      }
      if (end === 0 && endLayer) {
        const lastSpans = endLayer.querySelectorAll<HTMLElement>("span[data-char-end]");
        if (lastSpans.length) end = parseInt(lastSpans[lastSpans.length - 1].getAttribute("data-char-end") ?? "0", 10);
      }
    }

    const resolvedStart = Math.min(start, end);
    const resolvedEnd = Math.max(start, end);

    // Collect highlight bounding boxes as page-relative ratios (0–1).
    // Range.getClientRects() returns the exact visual line-by-line rects of the selection —
    // no span iteration or char-offset math needed, works for multi-column layouts.
    const pdfRects: import("@/types").PdfRect[] = [];

    const findTextLayerOf = (node: Node): HTMLElement | null => {
      let el: HTMLElement | null = node.nodeType === Node.TEXT_NODE ? node.parentElement : node as HTMLElement;
      while (el && !el.hasAttribute("data-pdf-text-layer")) el = el.parentElement;
      return el;
    };

    const tl1 = findTextLayerOf(range.startContainer);
    const tl2 = findTextLayerOf(range.endContainer);

    const clientRects = Array.from(range.getClientRects());
    for (const cr of clientRects) {
      if (cr.width < 2) continue;

      // Match this rect to its text layer by checking containment
      let textLayer: HTMLElement | null = null;
      for (const tl of [tl1, tl2]) {
        if (!tl) continue;
        const tlRect = tl.getBoundingClientRect();
        if (cr.left >= tlRect.left - 2 && cr.right <= tlRect.right + 2) {
          textLayer = tl;
          break;
        }
      }
      if (!textLayer) textLayer = tl1;
      if (!textLayer) continue;

      const layerRect = textLayer.getBoundingClientRect();
      if (layerRect.width === 0 || layerRect.height === 0) continue;
      const pageIndex = parseInt(textLayer.dataset.pageIndex ?? "0", 10);

      pdfRects.push({
        pageIndex,
        x: (cr.left - layerRect.left) / layerRect.width,
        y: (cr.top - layerRect.top) / layerRect.height,
        width: cr.width / layerRect.width,
        height: Math.max(cr.height, 8) / layerRect.height,
      });
    }

    return { start: resolvedStart, end: resolvedEnd, pdfRects };
  } catch {
    return { start: 0, end: 0, pdfRects: [] };
  }
}
