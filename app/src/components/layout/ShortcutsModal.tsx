import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Keyboard,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';
import {
  CUSTOM_SHORTCUT_ACTIONS,
  formatKeyCombo,
  ShortcutCategory,
  ShortcutEntry,
  useShortcutsStore,
} from '../../store/shortcuts.store';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type FilterTab = 'all' | ShortcutCategory;

const CATEGORY_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'voucher', label: 'Direct Vouchers' },
  { id: 'navigation', label: 'Workspace Navigation' },
  { id: 'forms_pos', label: 'Forms, Search & POS' },
  { id: 'custom', label: 'Custom' },
];

const CATEGORY_META: Record<ShortcutCategory, { title: string; accent: string }> = {
  voucher: { title: 'Direct Voucher Actions', accent: 'text-primary' },
  navigation: { title: 'Workspace Navigation', accent: 'text-emerald-600 dark:text-emerald-400' },
  forms_pos: { title: 'Forms, Search & POS', accent: 'text-amber-600 dark:text-amber-400' },
  custom: { title: 'Custom Shortcuts', accent: 'text-violet-600 dark:text-violet-400' },
};

const formatDisplayKeys = (keys: string): string => {
  if (!keys) return 'Unassigned';
  return keys.replace(/\+/g, ' + ').replace(/\s+\/\s+/g, ' / ');
};

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
  const {
    shortcuts,
    findConflict,
    updateBinding,
    addCustomShortcut,
    deleteCustomShortcut,
    resetShortcut,
    resetAllShortcuts,
  } = useShortcutsStore();

  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [justSavedId, setJustSavedId] = useState<string | null>(null);
  const [conflictState, setConflictState] = useState<{
    targetId: string;
    newKeys: string;
    conflictEntry: ShortcutEntry;
  } | null>(null);

  // Add Custom Shortcut panel state
  const [showAddForm, setShowAddForm] = useState(false);
  const [customLabel, setCustomLabel] = useState('');
  const [customActionSearch, setCustomActionSearch] = useState('');
  const [customActionId, setCustomActionId] = useState(CUSTOM_SHORTCUT_ACTIONS[0].id);
  const [customKeys, setCustomKeys] = useState('');
  const [isRecordingCustom, setIsRecordingCustom] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  // Only allow Esc to dismiss the modal when not actively recording a key or resolving a conflict
  useEscapeKeyDismiss(isOpen && !recordingId && !isRecordingCustom && !conflictState, onClose);

  useEffect(() => {
    if (!isOpen) {
      setRecordingId(null);
      setIsRecordingCustom(false);
      setConflictState(null);
      setShowAddForm(false);
      setConfirmResetAll(false);
      setCustomError(null);
    }
  }, [isOpen]);

  // Brief saved checkmark feedback
  useEffect(() => {
    if (!justSavedId) return;
    const t = window.setTimeout(() => setJustSavedId(null), 1600);
    return () => window.clearTimeout(t);
  }, [justSavedId]);

  // Live key listener when recording a row binding or custom shortcut binding
  useEffect(() => {
    if (!isOpen || (!recordingId && !isRecordingCustom)) return;

    const handleRecordKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        setRecordingId(null);
        setIsRecordingCustom(false);
        return;
      }

      const combo = formatKeyCombo(e);
      if (!combo) return;

      if (isRecordingCustom) {
        setCustomKeys(combo);
        setIsRecordingCustom(false);
        const existing = findConflict(combo);
        if (existing) {
          setCustomError(`Already assigned to "${existing.label}". Saving will replace it.`);
        } else {
          setCustomError(null);
        }
        return;
      }

      if (recordingId) {
        const conflict = findConflict(combo, recordingId);
        setRecordingId(null);
        if (conflict) {
          setConflictState({ targetId: recordingId, newKeys: combo, conflictEntry: conflict });
        } else {
          updateBinding(recordingId, combo, false);
          setJustSavedId(recordingId);
          setConflictState(null);
        }
      }
    };

    window.addEventListener('keydown', handleRecordKeyDown, true);
    return () => window.removeEventListener('keydown', handleRecordKeyDown, true);
  }, [isOpen, recordingId, isRecordingCustom, findConflict, updateBinding]);

  const filteredShortcuts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return shortcuts.filter((s) => {
      if (activeTab !== 'all' && s.category !== activeTab) return false;
      if (!q) return true;
      return (
        s.label.toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q) ||
        s.keys.toLowerCase().includes(q)
      );
    });
  }, [shortcuts, activeTab, searchQuery]);

  const groupedSections = useMemo(() => {
    const order: ShortcutCategory[] = ['voucher', 'navigation', 'forms_pos', 'custom'];
    return order
      .map((cat) => ({
        category: cat,
        items: filteredShortcuts.filter((s) => s.category === cat),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [filteredShortcuts]);

  const filteredActionOptions = useMemo(() => {
    const q = customActionSearch.trim().toLowerCase();
    if (!q) return CUSTOM_SHORTCUT_ACTIONS;
    return CUSTOM_SHORTCUT_ACTIONS.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q)
    );
  }, [customActionSearch]);

  const handleSaveCustom = () => {
    const action = CUSTOM_SHORTCUT_ACTIONS.find((a) => a.id === customActionId);
    if (!action) {
      setCustomError('Please choose an action or page.');
      return;
    }
    if (!customKeys.trim()) {
      setCustomError('Please record a key combination (e.g. Alt+Q or Ctrl+Shift+R).');
      return;
    }
    const label = customLabel.trim() || action.label;
    const created = addCustomShortcut({
      label,
      description: action.description,
      actionType: action.actionType,
      target: action.target,
      keys: customKeys.trim(),
    });
    setCustomLabel('');
    setCustomKeys('');
    setCustomActionSearch('');
    setCustomError(null);
    setShowAddForm(false);
    setActiveTab('all');
    setJustSavedId(created.id);
  };

  if (!isOpen) return null;

  const customCount = shortcuts.filter((s) => s.isCustom).length;

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[92vw] max-w-5xl max-h-[85vh] bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
      >
        {/* Fixed Header */}
        <div className="px-6 pt-5 pb-4 border-b border-border bg-card shrink-0 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                <Keyboard className="w-5 h-5 text-primary" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-foreground tracking-tight">
                  Keyboard Shortcuts
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Click any shortcut badge to record a new key combination.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowAddForm((prev) => !prev);
                  setRecordingId(null);
                  setConflictState(null);
                  setCustomError(null);
                }}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold shadow-sm transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Custom Shortcut</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close shortcuts manager"
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Search + Category Tabs */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              {CATEGORY_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'bg-secondary/70 text-muted-foreground hover:text-foreground hover:bg-secondary'
                    }`}
                  >
                    {tab.label}
                    {tab.id === 'custom' && customCount > 0 ? ` (${customCount})` : ''}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full md:w-72 shrink-0">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search shortcuts or keys..."
                className="w-full h-9 pl-9 pr-8 rounded-lg border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Inline Add Custom Shortcut Panel */}
          {showAddForm && (
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-foreground uppercase tracking-wider">
                  Add Custom Shortcut
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddForm(false);
                    setIsRecordingCustom(false);
                    setCustomError(null);
                  }}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-muted-foreground">
                    Label
                  </label>
                  <input
                    type="text"
                    value={customLabel}
                    onChange={(e) => setCustomLabel(e.target.value)}
                    placeholder="e.g., Open GST Reports"
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-muted-foreground">
                    Action / Page
                  </label>
                  <div className="space-y-1">
                    <input
                      type="text"
                      value={customActionSearch}
                      onChange={(e) => {
                        setCustomActionSearch(e.target.value);
                        const match = CUSTOM_SHORTCUT_ACTIONS.find((a) =>
                          a.label.toLowerCase().includes(e.target.value.trim().toLowerCase())
                        );
                        if (match) setCustomActionId(match.id);
                      }}
                      placeholder="Filter actions..."
                      className="w-full h-8 px-2.5 rounded-lg border border-border bg-background text-[11px] text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                    <select
                      value={customActionId}
                      onChange={(e) => setCustomActionId(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    >
                      {filteredActionOptions.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label} — {a.group}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-muted-foreground">
                    Key Combination
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setRecordingId(null);
                      setIsRecordingCustom(true);
                    }}
                    className={`w-full h-9 px-3 rounded-lg border text-xs font-mono font-semibold transition-all cursor-pointer flex items-center justify-center ${
                      isRecordingCustom
                        ? 'border-primary bg-primary/15 text-primary ring-2 ring-primary/30 animate-pulse'
                        : 'border-border bg-background text-foreground hover:border-primary/60'
                    }`}
                  >
                    {isRecordingCustom
                      ? 'Press keys… (Esc to cancel)'
                      : customKeys
                        ? formatDisplayKeys(customKeys)
                        : 'Click to record keys'}
                  </button>
                </div>
              </div>

              {customError && (
                <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{customError}</span>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleSaveCustom}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Shortcut</span>
                </button>
              </div>
            </div>
          )}

          {/* Inline Conflict Warning Banner */}
          {conflictState && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  <kbd className="px-1.5 py-0.5 rounded bg-background border border-border font-mono font-semibold text-foreground">
                    {formatDisplayKeys(conflictState.newKeys)}
                  </kbd>{' '}
                  is already used by{' '}
                  <strong className="font-semibold">"{conflictState.conflictEntry.label}"</strong>.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    updateBinding(conflictState.targetId, conflictState.newKeys, true);
                    setJustSavedId(conflictState.targetId);
                    setConflictState(null);
                  }}
                  className="h-7 px-3 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
                >
                  Replace
                </button>
                <button
                  type="button"
                  onClick={() => setConflictState(null)}
                  className="h-7 px-3 rounded-md border border-border bg-background hover:bg-secondary text-foreground font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {groupedSections.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Keyboard className="w-8 h-8 text-muted-foreground/50 mx-auto" />
              <p className="text-sm font-medium text-foreground">
                {activeTab === 'custom'
                  ? 'No custom shortcuts yet.'
                  : 'No shortcuts match your search.'}
              </p>
              <p className="text-xs text-muted-foreground">
                {activeTab === 'custom'
                  ? 'Click "+ Add Custom Shortcut" above to bind your own key combination.'
                  : 'Try searching by action name or key (for example, "Sale" or "Alt").'}
              </p>
            </div>
          ) : (
            groupedSections.map((section) => {
              const meta = CATEGORY_META[section.category];
              return (
                <section key={section.category} className="space-y-3">
                  <div className="flex items-center justify-between border-b border-border pb-1.5">
                    <h3 className={`text-xs font-bold uppercase tracking-wider ${meta.accent}`}>
                      {meta.title}
                    </h3>
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {section.items.length} {section.items.length === 1 ? 'shortcut' : 'shortcuts'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                    {section.items.map((item) => {
                      const isRecording = recordingId === item.id;
                      const isModified = !item.isCustom && item.keys !== item.defaultKeys;
                      const isSaved = justSavedId === item.id;

                      return (
                        <div
                          key={item.id}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-all ${
                            isRecording
                              ? 'border-primary bg-primary/5 ring-2 ring-primary/25'
                              : isSaved
                                ? 'border-emerald-500/50 bg-emerald-500/5'
                                : 'border-border bg-background/60 hover:bg-secondary/40'
                          }`}
                        >
                          <div className="min-w-0 flex-1 pr-1">
                            <div className="text-[13px] font-semibold text-foreground leading-snug">
                              {item.label}
                            </div>
                            {item.description && (
                              <div className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                                {item.description}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isSaved && (
                              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            )}
                            {item.readonly ? (
                              <kbd className="px-2.5 py-1 rounded-lg bg-secondary border border-border font-mono text-[11px] font-semibold text-muted-foreground whitespace-nowrap">
                                {formatDisplayKeys(item.keys)}
                              </kbd>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setIsRecordingCustom(false);
                                  setConflictState(null);
                                  setRecordingId(isRecording ? null : item.id);
                                }}
                                title={
                                  isRecording
                                    ? 'Press a new key combination or Esc to cancel'
                                    : 'Click to change shortcut'
                                }
                                className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                                  isRecording
                                    ? 'border-primary bg-primary text-primary-foreground animate-pulse'
                                    : !item.keys
                                      ? 'border-dashed border-amber-500/60 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                      : 'border-border bg-secondary hover:border-primary/60 hover:bg-primary/10 text-foreground'
                                }`}
                              >
                                {isRecording ? 'Press keys…' : formatDisplayKeys(item.keys)}
                              </button>
                            )}

                            {isModified && (
                              <button
                                type="button"
                                onClick={() => {
                                  resetShortcut(item.id);
                                  setJustSavedId(item.id);
                                }}
                                title={`Reset to default (${formatDisplayKeys(item.defaultKeys)})`}
                                className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {item.isCustom && (
                              <button
                                type="button"
                                onClick={() => deleteCustomShortcut(item.id)}
                                title="Delete custom shortcut"
                                className="p-1.5 rounded-md text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>

        {/* Fixed Footer */}
        <div className="px-6 py-3.5 border-t border-border bg-card shrink-0 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-muted-foreground">
            Tip: Shortcuts pause automatically while typing in text fields.
          </p>

          <div className="flex items-center gap-2">
            {confirmResetAll ? (
              <>
                <span className="text-xs font-medium text-foreground">
                  Reset all shortcuts to defaults?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    resetAllShortcuts();
                    setConfirmResetAll(false);
                    setConflictState(null);
                    setRecordingId(null);
                  }}
                  className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetAll(false)}
                  className="h-8 px-3 rounded-lg border border-border bg-background hover:bg-secondary text-foreground text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmResetAll(true)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-background hover:bg-secondary text-foreground text-xs font-semibold transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset All to Defaults</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
