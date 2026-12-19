// (Mac version) Makes the page feel at home on a Mac: Cmd works where the Windows app uses Ctrl
// (Cmd+K search, Cmd+1-9 pages, Cmd+B in Docs ...), and shortcut labels say ⌘ instead of Ctrl.
// Does nothing on Windows (main.py marks the page <html class="mac"> only on a Mac).
(function () {
  if (!document.documentElement.classList.contains("mac")) return;

  // Cmd+key -> the same key with Ctrl, for the page's own shortcuts. Copy, paste, cut, select all,
  // undo/redo, quit, close, hide and minimize stay with the Mac itself.
  const MAC_OWN = new Set(["c", "v", "x", "a", "z", "y", "q", "w", "h", "m"]);
  window.addEventListener("keydown", (e) => {
    if (!e.metaKey || e.ctrlKey || e.__macBridged || MAC_OWN.has((e.key || "").toLowerCase())) return;
    if (["Meta", "Shift", "Alt", "Control"].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const copy = new KeyboardEvent("keydown", {
      key: e.key, code: e.code, location: e.location, repeat: e.repeat, ctrlKey: true, metaKey: false,
      shiftKey: e.shiftKey, altKey: e.altKey, bubbles: true, cancelable: true, composed: true });
    copy.__macBridged = true;
    (e.target || document).dispatchEvent(copy);
  }, true);

  // "Ctrl+K" -> "⌘K" in shortcut labels and tooltips (not in anything you write yourself).
  const fix = (t) => t.replace(/\bCtrl ?\+ ?/g, "⌘").replace(/\bCtrl and /g, "⌘ and ").replace(/\bCtrl\b ?/g, "⌘");
  const LABELS = "kbd, .shortcuts-list, .quick-foot, .set-help, .qk-key, [class*='quick'] .key";
  function fixIn(root) {
    if (!(root instanceof Element)) return;
    if (root.closest("[contenteditable], textarea, input, #docsTab .doc-page")) return;
    if (root.title && root.title.includes("Ctrl")) root.title = fix(root.title);
    root.querySelectorAll("[title*='Ctrl']").forEach((el) => { el.title = fix(el.title); });
    const parts = root.matches(LABELS) ? [root] : [...root.querySelectorAll(LABELS)];
    parts.forEach((el) => {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeValue.includes("Ctrl")) n.nodeValue = fix(n.nodeValue);
    });
  }
  const start = () => {
    fixIn(document.body);
    new MutationObserver((changes) => changes.forEach((c) => c.addedNodes.forEach(fixIn))).observe(document.body, { childList: true, subtree: true });
  };
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
