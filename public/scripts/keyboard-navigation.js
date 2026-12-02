(function installKeyboardNavigation() {
  'use strict';
  if (window.txtReaderKeyboardNavigationInstalled) return;
  window.txtReaderKeyboardNavigationInstalled = true;
  var lastTarget = null, lastRoot = null, lastStep = 0;
  var nativeKeys = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="slider"],[role="spinbutton"],[role="listbox"],[role="tree"],[role="menu"],[role="tablist"],audio,video';
  function visible(node) {
    return node instanceof Element && node.isConnected && !node.closest('[hidden],[inert],[aria-hidden="true"]') && node.getClientRects().length > 0;
  }
  function scrollable(node) {
    return visible(node) && node.scrollHeight > node.clientHeight + 1 && /auto|scroll|overlay/.test(getComputedStyle(node).overflowY);
  }
  function nearestRoot(node, boundary) {
    for (var current = node; current instanceof Element; current = current.parentElement) {
      if (scrollable(current)) return current;
      if (current === boundary) break;
    }
    return null;
  }
  function focusCard(card) {
    var target = card.matches('.library-shelf-card') && card.tabIndex < 0 ? card.querySelector('.library-shelf-open-btn') : card;
    if (!target) return;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
  }
  function moveLibrary(target, direction, event) {
    var list = target.closest('#novel-list');
    if (!list) return false;
    var cards = Array.from(list.querySelectorAll('.library-shelf-card,[tabindex].novel-item:not(.library-shelf-card),[tabindex].ep-item,.library-row-open-btn')).filter(visible);
    if (!cards.length) return false;
    var current = cards.find(function(card) { return card === target || card.contains(target); });
    // Keep per-card favorite/menu buttons on their normal Tab path.
    if (current && target.closest('button,a') && !target.closest('.library-shelf-open-btn,.library-row-open-btn')) return false;
    event.preventDefault();
    if (!current) {
      var box = list.getBoundingClientRect();
      var shown = cards.filter(function(card) { var r=card.getBoundingClientRect(); return r.bottom>box.top && r.top<box.bottom; });
      focusCard(direction > 0 ? (shown[0] || cards[0]) : (shown.at(-1) || cards.at(-1)));
      return true;
    }
    var origin = current.getBoundingClientRect(), x = (origin.left + origin.right) / 2;
    var next = cards.filter(function(card) { return direction * (card.getBoundingClientRect().top - origin.top) > 4; });
    next.sort(function(a,b) {
      var ar=a.getBoundingClientRect(),br=b.getBoundingClientRect();
      return Math.abs(ar.top-origin.top)-Math.abs(br.top-origin.top) || Math.abs((ar.left+ar.right)/2-x)-Math.abs((br.left+br.right)/2-x);
    });
    if (next.length) focusCard(next[0]);
    else {
      // Reach the lazy-loading boundary without moving focus to another control.
      var root = nearestRoot(current, list);
      if (root) root.scrollBy({top:direction * root.clientHeight * .8,behavior:'instant'});
    }
    return true;
  }
  document.addEventListener('pointerdown', function(event) { lastTarget = event.target; }, {passive:true,capture:true});
  document.addEventListener('scroll', function(event) {
    if (scrollable(event.target)) lastRoot = event.target;
  }, {passive:true,capture:true});
  window.addEventListener('keydown', function(event) {
    if (!['ArrowUp','ArrowDown'].includes(event.key) || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    var target = event.target instanceof Element ? event.target : document.body;
    if (target.closest(nativeKeys) && !target.closest('.library-shelf-grid[role="listbox"]')) return;
    if (target.closest('input,textarea,select,[contenteditable]')) return;
    var app = window.TxtReaderRebuild;
    if (app && Object.values(app.state?.prefs?.shortcuts || {}).some(function(value){return Array.isArray(value)?value.includes(event.key):value===event.key;})) return;
    var dialogs = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]')).filter(visible);
    var dialog = target.closest('[role="dialog"][aria-modal="true"]') || dialogs.sort(function(a,b) {return (Number(getComputedStyle(b).zIndex)||0)-(Number(getComputedStyle(a).zIndex)||0);})[0];
    if (!dialog && visible(document.getElementById('reader')) && !document.body.classList.contains('settings-page-active') && !target.closest('#novel-list,.sidebar')) return;
    if (!dialog && (target === document.body || target === document.documentElement)) {
      if (visible(lastTarget)) target = lastTarget;
      else if (visible(document.getElementById('novel-list'))) target = document.getElementById('novel-list');
    }
    if (dialog && !dialog.contains(target)) target = dialog;
    var direction = event.key === 'ArrowDown' ? 1 : -1;
    var time = performance.now();
    if (event.repeat && time - lastStep < 120) { event.preventDefault(); return; }
    lastStep = time;
    if (moveLibrary(target, direction, event)) return;
    var root = nearestRoot(target, dialog);
    if (!root && dialog) root = Array.from(dialog.querySelectorAll('*')).find(scrollable) || dialog;
    if (!root && visible(lastRoot)) root = lastRoot;
    if (!root) root = document.scrollingElement;
    if (!root) return;
    // Consume the key even at a boundary so nested panels cannot scroll the page behind them.
    event.preventDefault();
    root.scrollBy({top:direction * Math.max(1, Math.round(root.clientHeight * .8)),behavior:'instant'});
  });
})();
