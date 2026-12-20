/**
 * Returns true if the user currently has a non-empty text selection.
 * Used as a guard on clickable table rows and cards so dragging to copy text
 * never accidentally triggers navigation or opens a modal.
 */
export function hasActiveTextSelection(): boolean {
  if (typeof window === 'undefined' || !window.getSelection) return false;
  return Boolean(window.getSelection()?.toString().trim());
}

/**
 * Returns true if the event target is an editable form control where native
 * cursor/arrow/enter/space behavior must be preserved.
 */
export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}
