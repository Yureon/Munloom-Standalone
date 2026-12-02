(function () {
  'use strict';
  if (!/\bAndroid\b/i.test(navigator.userAgent) || !/\bSamsungBrowser\//i.test(navigator.userAgent)) return;

  const standalone = matchMedia('(display-mode: standalone)');
  const root = document.documentElement;
  const statusBarClearance = 8;
  let previous;

  function update() {
    const dpr = window.devicePixelRatio || 1;
    // Galaxy Z Flip3: the same installed app reported 2640 physical pixels
    // with the overlap and 2546 when Android reserved the status bar.
    // Use the layout viewport itself. Screen dimensions can describe a
    // different rectangle, and innerWidth/innerHeight are rounded to integers.
    const width = window.innerWidth;
    const height = window.innerHeight;
    const matchesMeasuredViewport = Math.abs(width - 411.43) <= 1 &&
      Math.abs(height - 1005.71) <= 1;
    const matchesFullDisplayPixels = Math.abs(width - 1080 / dpr) <= 1 &&
      Math.abs(height - 2640 / dpr) <= 1;
    const needsInset = standalone.matches && (matchesMeasuredViewport || matchesFullDisplayPixels) &&
      !document.fullscreenElement && !document.webkitFullscreenElement;
    const overlap = needsInset ? Math.ceil(width * 94 / 1080) + statusBarClearance : 0;
    if (previous === overlap) return;
    previous = overlap;
    root.dataset.pwaStatusBar = overlap ? 'applied' : 'inactive';
    if (overlap) root.style.setProperty('--pwa-status-bar-overlap', overlap + 'px');
    else root.style.removeProperty('--pwa-status-bar-overlap');
  }

  update();
  if (standalone.addEventListener) standalone.addEventListener('change', update);
  else standalone.addListener?.(update);
  window.addEventListener('resize', update, { passive: true });
  window.addEventListener('pageshow', update);
  document.addEventListener('fullscreenchange', update);
  document.addEventListener('webkitfullscreenchange', update);
})();
