const HOST_ID = 'fm-ghostpilot-overlay-host';
const TRAIL_COUNT = 3;
const OVERLAY_CSS = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483645;
  pointer-events: none;
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
.fm-gp-veil {
  position: fixed;
  background: rgba(5, 5, 16, 0.34);
  backdrop-filter: blur(1.5px);
  pointer-events: none;
  transition: opacity 180ms ease;
  opacity: 0;
}
.fm-gp-veil.active {
  opacity: 1;
}
.fm-gp-ring {
  position: fixed;
  pointer-events: none;
  border-radius: 12px;
  border: 2px solid #06B6D4;
  box-shadow: 0 0 0 1px rgba(124, 58, 237, 0.55), 0 0 28px rgba(6, 182, 212, 0.35);
  transition: opacity 180ms ease, left 160ms ease, top 160ms ease, width 160ms ease, height 160ms ease;
  opacity: 0;
}
.fm-gp-ring.active {
  opacity: 1;
}
.fm-gp-ring-label {
  position: absolute;
  top: -28px;
  left: 0;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: #F8FAFC;
  background: rgba(10, 10, 18, 0.92);
  border: 1px solid rgba(6, 182, 212, 0.55);
  border-radius: 999px;
  padding: 3px 10px;
  box-shadow: 0 6px 20px rgba(5, 5, 16, 0.35);
}
.fm-gp-cursor {
  position: fixed;
  left: 0;
  top: 0;
  width: 26px;
  height: 26px;
  pointer-events: none;
  opacity: 0;
  transform: translate3d(-100px, -100px, 0);
  transition: opacity 140ms ease;
  filter: drop-shadow(0 4px 12px rgba(6, 182, 212, 0.55));
}
.fm-gp-cursor.active {
  opacity: 1;
}
.fm-gp-cursor.tap::after {
  content: "";
  position: absolute;
  left: 2px;
  top: 2px;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  border: 2px solid #10B981;
  animation: fm-gp-ripple 520ms ease-out forwards;
}
.fm-gp-trail {
  position: fixed;
  left: 0;
  top: 0;
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: linear-gradient(135deg, #7C3AED, #06B6D4);
  pointer-events: none;
  opacity: 0;
  transform: translate3d(-100px, -100px, 0);
}
.fm-gp-mission {
  position: fixed;
  top: 14px;
  left: 50%;
  transform: translateX(-50%) translateY(-8px);
  display: inline-flex;
  align-items: center;
  gap: 10px;
  max-width: calc(100vw - 24px);
  padding: 8px 12px;
  border-radius: 999px;
  background: rgba(10, 10, 18, 0.92);
  color: #F8FAFC;
  border: 1px solid rgba(6, 182, 212, 0.45);
  box-shadow: 0 12px 34px rgba(5, 5, 16, 0.42);
  backdrop-filter: blur(12px);
  pointer-events: auto;
  opacity: 0;
  visibility: hidden;
  transition: opacity 180ms ease, transform 180ms ease, visibility 180ms ease;
  font-size: 12px;
  line-height: 1.3;
}
.fm-gp-mission.active {
  opacity: 1;
  visibility: visible;
  transform: translateX(-50%) translateY(0);
}
.fm-gp-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #10B981;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.25);
  flex-shrink: 0;
}
.fm-gp-step {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  color: #67E8F9;
  flex-shrink: 0;
}
.fm-gp-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 340px;
}
.fm-gp-btn {
  appearance: none;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.08);
  color: #F8FAFC;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 140ms ease, border-color 140ms ease;
}
.fm-gp-btn:hover {
  background: rgba(6, 182, 212, 0.22);
  border-color: rgba(6, 182, 212, 0.6);
}
.fm-gp-btn[hidden] {
  display: none;
}
@keyframes fm-gp-ripple {
  0% { transform: scale(0.6); opacity: 0.95; }
  100% { transform: scale(2.4); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .fm-gp-veil, .fm-gp-ring, .fm-gp-cursor, .fm-gp-mission { transition: none; }
  .fm-gp-cursor.tap::after { animation: none; }
}
`;
function clampRect(rect, viewportW, viewportH, paddingPx) {
    const left = Math.max(0, Math.round(rect.left - paddingPx));
    const top = Math.max(0, Math.round(rect.top - paddingPx));
    const right = Math.min(viewportW, Math.round(rect.left + rect.width + paddingPx));
    const bottom = Math.min(viewportH, Math.round(rect.top + rect.height + paddingPx));
    return {
        left,
        top,
        right,
        bottom,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
    };
}
/**
 * GhostPilot 4.0 Visual Overlay Kit.
 * Zero-dependency Shadow DOM visual layer providing:
 * 1) Spotlight Curtain around evidence/targets
 * 2) Minimum-Jerk Cursor with spectral trail
 * 3) Live Mission Bar with 1-click Undo & Takeover
 */
export class GhostPilotOverlay {
    constructor(options = {}) {
        var _a, _b;
        this.host = null;
        this.root = null;
        this.veils = [];
        this.ringEl = null;
        this.ringLabelEl = null;
        this.cursorEl = null;
        this.trailEls = [];
        this.trailHistory = [];
        this.missionEl = null;
        this.stepEl = null;
        this.labelEl = null;
        this.undoBtn = null;
        this.takeoverBtn = null;
        this.spotlightTarget = null;
        this.spotlightPadding = 8;
        this.spotlightTimer = null;
        this.missionTimer = null;
        this.tapTimer = null;
        this.activeMotion = null;
        this.repositionListener = null;
        this.scope = (_a = options.scope) !== null && _a !== void 0 ? _a : globalThis;
        this.locale = (_b = options.locale) !== null && _b !== void 0 ? _b : 'cs';
        this.explicitReducedMotion = options.reducedMotion;
        this.onUndo = options.onUndo;
        this.onTakeover = options.onTakeover;
    }
    getDocument() {
        var _a;
        if (typeof this.scope.document !== 'undefined')
            return this.scope.document;
        if (typeof ((_a = this.scope.window) === null || _a === void 0 ? void 0 : _a.document) !== 'undefined')
            return this.scope.window.document;
        return null;
    }
    getWindow() {
        var _a;
        if (typeof this.scope.window !== 'undefined')
            return this.scope.window;
        if (typeof ((_a = this.scope.document) === null || _a === void 0 ? void 0 : _a.defaultView) !== 'undefined')
            return this.scope.document.defaultView;
        return null;
    }
    prefersReducedMotion() {
        var _a, _b;
        if (typeof this.explicitReducedMotion === 'boolean')
            return this.explicitReducedMotion;
        const win = this.getWindow();
        try {
            return Boolean((_b = (_a = win === null || win === void 0 ? void 0 : win.matchMedia) === null || _a === void 0 ? void 0 : _a.call(win, '(prefers-reduced-motion: reduce)')) === null || _b === void 0 ? void 0 : _b.matches);
        }
        catch {
            return false;
        }
    }
    setLocale(locale) {
        this.locale = locale;
        if (this.undoBtn) {
            this.undoBtn.textContent = locale === 'en' ? 'Undo' : 'Vrátit zpět';
        }
        if (this.takeoverBtn) {
            this.takeoverBtn.textContent = locale === 'en' ? 'Take over' : 'Převzít řízení';
        }
    }
    ensureMounted() {
        var _a;
        if (this.host && this.host.isConnected !== false)
            return true;
        const doc = this.getDocument();
        if (!doc || !doc.body || typeof doc.createElement !== 'function')
            return false;
        const existing = (_a = doc.getElementById) === null || _a === void 0 ? void 0 : _a.call(doc, HOST_ID);
        if (existing)
            existing.remove();
        const host = doc.createElement('div');
        host.id = HOST_ID;
        host.setAttribute('data-fm-agent-ui', 'true');
        host.setAttribute('data-fm-ui', 'true');
        let container;
        if (typeof host.attachShadow === 'function') {
            container = host.attachShadow({ mode: 'open' });
        }
        else {
            container = host;
        }
        const style = doc.createElement('style');
        style.textContent = OVERLAY_CSS;
        container.appendChild(style);
        // 4-pane Spotlight Curtain veils (top, bottom, left, right)
        this.veils = [];
        for (let i = 0; i < 4; i += 1) {
            const veil = doc.createElement('div');
            veil.className = 'fm-gp-veil';
            veil.setAttribute('data-fm-veil', String(i));
            container.appendChild(veil);
            this.veils.push(veil);
        }
        const ring = doc.createElement('div');
        ring.className = 'fm-gp-ring';
        ring.setAttribute('data-fm-spotlight-ring', 'true');
        const ringLabel = doc.createElement('div');
        ringLabel.className = 'fm-gp-ring-label';
        ringLabel.hidden = true;
        ring.appendChild(ringLabel);
        container.appendChild(ring);
        this.ringEl = ring;
        this.ringLabelEl = ringLabel;
        // Spectral trail dots
        this.trailEls = [];
        for (let i = 0; i < TRAIL_COUNT; i += 1) {
            const dot = doc.createElement('div');
            dot.className = 'fm-gp-trail';
            dot.setAttribute('data-fm-trail', String(i));
            container.appendChild(dot);
            this.trailEls.push(dot);
        }
        // Cursor element
        const cursor = doc.createElement('div');
        cursor.className = 'fm-gp-cursor';
        cursor.setAttribute('data-fm-cursor', 'true');
        cursor.setAttribute('aria-hidden', 'true');
        cursor.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="#06B6D4" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"><path d="M5 2.5l15 8.5-6.6 1.4L9.6 20.5z"/></svg>';
        container.appendChild(cursor);
        this.cursorEl = cursor;
        // Live Mission Bar
        const mission = doc.createElement('div');
        mission.className = 'fm-gp-mission';
        mission.setAttribute('data-fm-mission-bar', 'true');
        mission.setAttribute('role', 'status');
        mission.setAttribute('aria-live', 'polite');
        const dot = doc.createElement('span');
        dot.className = 'fm-gp-dot';
        dot.setAttribute('aria-hidden', 'true');
        mission.appendChild(dot);
        const stepEl = doc.createElement('span');
        stepEl.className = 'fm-gp-step';
        stepEl.hidden = true;
        mission.appendChild(stepEl);
        const labelEl = doc.createElement('span');
        labelEl.className = 'fm-gp-label';
        mission.appendChild(labelEl);
        const undoBtn = doc.createElement('button');
        undoBtn.type = 'button';
        undoBtn.className = 'fm-gp-btn';
        undoBtn.setAttribute('data-fm-overlay-undo', 'true');
        undoBtn.textContent = this.locale === 'en' ? 'Undo' : 'Vrátit zpět';
        undoBtn.hidden = true;
        undoBtn.addEventListener('click', (e) => {
            var _a;
            e.stopPropagation();
            void ((_a = this.onUndo) === null || _a === void 0 ? void 0 : _a.call(this));
        });
        mission.appendChild(undoBtn);
        const takeoverBtn = doc.createElement('button');
        takeoverBtn.type = 'button';
        takeoverBtn.className = 'fm-gp-btn';
        takeoverBtn.setAttribute('data-fm-overlay-takeover', 'true');
        takeoverBtn.textContent = this.locale === 'en' ? 'Take over' : 'Převzít řízení';
        takeoverBtn.addEventListener('click', (e) => {
            var _a;
            e.stopPropagation();
            this.hideAll();
            (_a = this.onTakeover) === null || _a === void 0 ? void 0 : _a.call(this);
        });
        mission.appendChild(takeoverBtn);
        container.appendChild(mission);
        doc.body.appendChild(host);
        this.host = host;
        this.root = container;
        this.missionEl = mission;
        this.stepEl = stepEl;
        this.labelEl = labelEl;
        this.undoBtn = undoBtn;
        this.takeoverBtn = takeoverBtn;
        return true;
    }
    getShadowRoot() {
        return this.root;
    }
    layoutSpotlight() {
        var _a, _b, _c;
        if (!this.spotlightTarget || !this.ringEl || this.veils.length < 4)
            return;
        const win = this.getWindow();
        const viewportW = (win === null || win === void 0 ? void 0 : win.innerWidth) || 1280;
        const viewportH = (win === null || win === void 0 ? void 0 : win.innerHeight) || 720;
        const rawRect = (_c = (_b = (_a = this.spotlightTarget).getBoundingClientRect) === null || _b === void 0 ? void 0 : _b.call(_a)) !== null && _c !== void 0 ? _c : { left: 0, top: 0, width: 0, height: 0 };
        const box = clampRect(rawRect, viewportW, viewportH, this.spotlightPadding);
        const topVeil = this.veils[0];
        const bottomVeil = this.veils[1];
        const leftVeil = this.veils[2];
        const rightVeil = this.veils[3];
        topVeil.style.left = '0px';
        topVeil.style.top = '0px';
        topVeil.style.width = `${viewportW}px`;
        topVeil.style.height = `${box.top}px`;
        bottomVeil.style.left = '0px';
        bottomVeil.style.top = `${box.bottom}px`;
        bottomVeil.style.width = `${viewportW}px`;
        bottomVeil.style.height = `${Math.max(0, viewportH - box.bottom)}px`;
        leftVeil.style.left = '0px';
        leftVeil.style.top = `${box.top}px`;
        leftVeil.style.width = `${box.left}px`;
        leftVeil.style.height = `${box.height}px`;
        rightVeil.style.left = `${box.right}px`;
        rightVeil.style.top = `${box.top}px`;
        rightVeil.style.width = `${Math.max(0, viewportW - box.right)}px`;
        rightVeil.style.height = `${box.height}px`;
        this.ringEl.style.left = `${box.left}px`;
        this.ringEl.style.top = `${box.top}px`;
        this.ringEl.style.width = `${box.width}px`;
        this.ringEl.style.height = `${box.height}px`;
    }
    showSpotlight(target, options = {}) {
        var _a, _b, _c, _d;
        if (!target || !this.ensureMounted())
            return false;
        this.clearSpotlight();
        this.spotlightTarget = target;
        this.spotlightPadding = (_a = options.paddingPx) !== null && _a !== void 0 ? _a : 8;
        this.layoutSpotlight();
        for (const veil of this.veils)
            veil.classList.add('active');
        (_b = this.ringEl) === null || _b === void 0 ? void 0 : _b.classList.add('active');
        if (this.ringLabelEl) {
            const label = ((_c = options.label) === null || _c === void 0 ? void 0 : _c.trim()) || '';
            this.ringLabelEl.textContent = label;
            this.ringLabelEl.hidden = !label;
        }
        const win = this.getWindow();
        if (win && typeof win.addEventListener === 'function') {
            this.repositionListener = () => this.layoutSpotlight();
            win.addEventListener('scroll', this.repositionListener, { passive: true, capture: true });
            win.addEventListener('resize', this.repositionListener, { passive: true });
        }
        const durationMs = (_d = options.durationMs) !== null && _d !== void 0 ? _d : 4200;
        if (durationMs > 0) {
            this.spotlightTimer = setTimeout(() => {
                this.spotlightTimer = null;
                this.clearSpotlight();
            }, durationMs);
        }
        return true;
    }
    clearSpotlight() {
        var _a;
        if (this.spotlightTimer) {
            clearTimeout(this.spotlightTimer);
            this.spotlightTimer = null;
        }
        const win = this.getWindow();
        if (this.repositionListener && win && typeof win.removeEventListener === 'function') {
            win.removeEventListener('scroll', this.repositionListener, { capture: true });
            win.removeEventListener('resize', this.repositionListener);
        }
        this.repositionListener = null;
        this.spotlightTarget = null;
        for (const veil of this.veils)
            veil.classList.remove('active');
        (_a = this.ringEl) === null || _a === void 0 ? void 0 : _a.classList.remove('active');
        if (this.ringLabelEl) {
            this.ringLabelEl.textContent = '';
            this.ringLabelEl.hidden = true;
        }
    }
    moveToPoint(x, y, tap = false) {
        if (!this.ensureMounted() || !this.cursorEl)
            return;
        const rx = Math.round(x);
        const ry = Math.round(y);
        this.cursorEl.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
        this.cursorEl.classList.add('active');
        if (!this.prefersReducedMotion()) {
            this.trailHistory.unshift({ x: rx, y: ry });
            if (this.trailHistory.length > TRAIL_COUNT + 1)
                this.trailHistory.pop();
            this.trailEls.forEach((dot, idx) => {
                const pt = this.trailHistory[idx + 1];
                if (!pt) {
                    dot.style.opacity = '0';
                    return;
                }
                dot.style.transform = `translate3d(${pt.x + 2}px, ${pt.y + 2}px, 0)`;
                dot.style.opacity = String(Math.max(0.12, 0.45 - idx * 0.14));
            });
        }
        else {
            for (const dot of this.trailEls)
                dot.style.opacity = '0';
        }
        if (tap) {
            this.cursorEl.classList.remove('tap');
            if (this.tapTimer)
                clearTimeout(this.tapTimer);
            this.cursorEl.classList.add('tap');
            this.tapTimer = setTimeout(() => {
                var _a;
                this.tapTimer = null;
                (_a = this.cursorEl) === null || _a === void 0 ? void 0 : _a.classList.remove('tap');
            }, 540);
        }
    }
    moveToElement(dispatcher, target, options = {}) {
        var _a, _b, _c, _d, _e;
        (_a = this.activeMotion) === null || _a === void 0 ? void 0 : _a.cancel();
        if (!this.ensureMounted())
            return { cancel: () => { } };
        const reduced = this.prefersReducedMotion();
        const homingOpts = {
            durationMs: reduced ? 16 : ((_b = options.durationMs) !== null && _b !== void 0 ? _b : 360),
            frameIntervalMs: (_c = options.frameIntervalMs) !== null && _c !== void 0 ? _c : 24,
            scroll: (_d = options.scroll) !== null && _d !== void 0 ? _d : false,
            autoUnfold: (_e = options.autoUnfold) !== null && _e !== void 0 ? _e : false,
            ...(options.clickOnLock !== undefined ? { clickOnLock: options.clickOnLock } : {}),
            ...(options.calloutLabel !== undefined ? { calloutLabel: options.calloutLabel } : {}),
            onFrame: (pt) => {
                this.moveToPoint(pt.x, pt.y, false);
            },
            onLocked: (lock) => {
                this.moveToPoint(lock.x, lock.y, true);
            },
        };
        const handle = dispatcher.homingLockToElement(target, homingOpts, this.scope);
        this.activeMotion = handle;
        return handle;
    }
    hideCursor() {
        var _a, _b;
        (_a = this.activeMotion) === null || _a === void 0 ? void 0 : _a.cancel();
        this.activeMotion = null;
        if (this.tapTimer) {
            clearTimeout(this.tapTimer);
            this.tapTimer = null;
        }
        this.trailHistory = [];
        (_b = this.cursorEl) === null || _b === void 0 ? void 0 : _b.classList.remove('active', 'tap');
        for (const dot of this.trailEls)
            dot.style.opacity = '0';
    }
    showMission(state) {
        var _a;
        if (!state.label.trim() || !this.ensureMounted() || !this.missionEl || !this.labelEl)
            return false;
        if (this.missionTimer) {
            clearTimeout(this.missionTimer);
            this.missionTimer = null;
        }
        this.labelEl.textContent = state.label.trim();
        if (this.stepEl) {
            if (typeof state.stepIndex === 'number' && typeof state.totalSteps === 'number' && state.totalSteps > 1) {
                const prefix = this.locale === 'en' ? 'Step' : 'Krok';
                this.stepEl.textContent = `${prefix} ${state.stepIndex + 1}/${state.totalSteps}`;
                this.stepEl.hidden = false;
            }
            else {
                this.stepEl.textContent = '';
                this.stepEl.hidden = true;
            }
        }
        if (this.undoBtn) {
            this.undoBtn.hidden = !state.canUndo;
        }
        if (this.takeoverBtn) {
            this.takeoverBtn.hidden = state.showTakeover === false;
        }
        this.missionEl.classList.add('active');
        const autoHideMs = (_a = state.autoHideMs) !== null && _a !== void 0 ? _a : 6000;
        if (autoHideMs > 0) {
            this.missionTimer = setTimeout(() => {
                this.missionTimer = null;
                this.clearMission();
            }, autoHideMs);
        }
        return true;
    }
    clearMission() {
        var _a;
        if (this.missionTimer) {
            clearTimeout(this.missionTimer);
            this.missionTimer = null;
        }
        (_a = this.missionEl) === null || _a === void 0 ? void 0 : _a.classList.remove('active');
    }
    hideAll() {
        this.hideCursor();
        this.clearSpotlight();
        this.clearMission();
    }
    destroy() {
        var _a;
        this.hideAll();
        try {
            (_a = this.host) === null || _a === void 0 ? void 0 : _a.remove();
        }
        catch { }
        this.host = null;
        this.root = null;
        this.veils = [];
        this.ringEl = null;
        this.ringLabelEl = null;
        this.cursorEl = null;
        this.trailEls = [];
        this.missionEl = null;
        this.stepEl = null;
        this.labelEl = null;
        this.undoBtn = null;
        this.takeoverBtn = null;
    }
}
//# sourceMappingURL=GhostPilotOverlay.js.map