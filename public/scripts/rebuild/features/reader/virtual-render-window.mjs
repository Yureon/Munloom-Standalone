import { clamp } from '../../core/utils.mjs';
import { findVirtualStartIndex, upperBoundVirtual } from './virtual-layout-anchor-utils.mjs';

export const READER_VIRTUAL_RENDER_WINDOW_MODULE_PASS = 'v807-reader-virtual-render-window-module-pass';
export const READER_VELOCITY_BUFFER_PASS = 'v149-reader-velocity-buffer-pass';

const VIRTUAL_OVERSCAN_MIN_PX = 2200;
const VIRTUAL_OVERSCAN_VIEWPORT_MULTIPLIER = 2.6;
const VIRTUAL_OVERSCAN_MAX_PX = 5600;
const VIRTUAL_OVERSCAN_VELOCITY_BOOST_MAX_PX = 3600;
const VIRTUAL_SCROLL_FAST_SPEED_PX_PER_MS = 1.35;
const VIRTUAL_SCROLL_VERY_FAST_SPEED_PX_PER_MS = 2.4;
const VIRTUAL_RENDER_REUSE_MARGIN_MIN_PX = 900;
const VIRTUAL_RENDER_REUSE_MARGIN_VIEWPORT_MULTIPLIER = 1.15;

// Export the policy used by the actual renderer; diagnostics must not maintain
// an independent copy of these values.
export const VIRTUAL_RENDER_WINDOW_POLICY = Object.freeze({
  overscanMinPx: VIRTUAL_OVERSCAN_MIN_PX,
  overscanViewportMultiplier: VIRTUAL_OVERSCAN_VIEWPORT_MULTIPLIER,
  overscanMaxPx: VIRTUAL_OVERSCAN_MAX_PX,
  overscanVelocityBoostMaxPx: VIRTUAL_OVERSCAN_VELOCITY_BOOST_MAX_PX,
  renderReuseMarginMinPx: VIRTUAL_RENDER_REUSE_MARGIN_MIN_PX,
  renderReuseMarginViewportMultiplier: VIRTUAL_RENDER_REUSE_MARGIN_VIEWPORT_MULTIPLIER
});

export function createVelocityBufferStats() {
  return {
    pass: READER_VELOCITY_BUFFER_PASS,
    lastVelocityPxMs: 0,
    lastOverscanPx: 0,
    fastFrames: 0,
    veryFastFrames: 0
  };
}

export function canReuseRenderedWindow(v, reader) {
  if (!reader || !Array.isArray(v?.prefix) || v.renderedStart < 0 || v.renderedEnd <= v.renderedStart) return false;
  const scrollTop = Math.max(0, Number(reader.scrollTop) || 0);
  const viewport = Math.max(1, Number(reader.clientHeight) || 0);
  const renderedTop = Math.max(0, Number(v.prefix[v.renderedStart]) || 0);
  const renderedBottom = Math.max(renderedTop, Number(v.prefix[v.renderedEnd]) || 0);
  const margin = Math.max(VIRTUAL_RENDER_REUSE_MARGIN_MIN_PX, Math.round(viewport * VIRTUAL_RENDER_REUSE_MARGIN_VIEWPORT_MULTIPLIER));
  const requiredTop = Math.max(0, scrollTop - margin);
  const requiredBottom = scrollTop + viewport + margin;
  const reusable = renderedTop <= requiredTop && renderedBottom >= requiredBottom;
  if (reusable) {
    v.renderReuseCount = (Number(v.renderReuseCount) || 0) + 1;
    v.lastRenderReuse = {
      reused: true,
      margin,
      scrollTop: Math.round(scrollTop),
      renderedStart: v.renderedStart,
      renderedEnd: v.renderedEnd
    };
  }
  return reusable;
}

export function getVirtualOverscanPx(v, reader, {comic=false,lowMemory=false}={}) {
  const viewport = Math.max(1, Number(reader?.clientHeight) || 0);
  const velocity = Math.max(0, Number(v?.lastScrollBufferVelocityPxMs) || 0);
  const boost = clamp(Math.round(velocity * 1500), 0, VIRTUAL_OVERSCAN_VELOCITY_BOOST_MAX_PX);
  // Preserve the reuse margin (1.15 viewports/900px) while reducing the
  // number of speculative image rows; do not modify text scrolling policy.
  const value = comic
    ? Math.max(1400,Math.round(viewport*1.7))+(lowMemory?0:Math.min(600,boost))
    : clamp(Math.round(viewport * VIRTUAL_OVERSCAN_VIEWPORT_MULTIPLIER) + boost, VIRTUAL_OVERSCAN_MIN_PX, VIRTUAL_OVERSCAN_MAX_PX + VIRTUAL_OVERSCAN_VELOCITY_BOOST_MAX_PX);
  const stats = v?.velocityBufferStats || createVelocityBufferStats();
  stats.lastVelocityPxMs = Math.round(velocity * 1000) / 1000;
  stats.lastOverscanPx = value;
  if (velocity >= VIRTUAL_SCROLL_FAST_SPEED_PX_PER_MS) stats.fastFrames += 1;
  if (velocity >= VIRTUAL_SCROLL_VERY_FAST_SPEED_PX_PER_MS) stats.veryFastFrames += 1;
  if (v) {
    v.velocityBufferStats = stats;
    v.velocityBufferPass = READER_VELOCITY_BUFFER_PASS;
  }
  return value;
}

export function findVisibleRange(v, top, bottom, maxRenderedRows = 180) {
  if (!Array.isArray(v?.rows) || !v.rows.length) return { start: 0, end: 0 };
  const start = findVirtualStartIndex(v, top);
  const endByViewport = upperBoundVirtual(v.prefix, bottom, start, v.rows.length);
  const maxRows = Math.max(1, Math.floor(Number(maxRenderedRows) || 180));
  const end = Math.max(start + 1, Math.min(v.rows.length, endByViewport, start + maxRows));
  return { start, end };
}
