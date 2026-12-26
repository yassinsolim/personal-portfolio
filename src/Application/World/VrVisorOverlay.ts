// Lightweight GPU-composited Meta Quest 3 binocular VR visor overlay for the
// Ready Player One sim-rig race-entry transition:
// - authentic dual-lens stereo goggle rim vignette (smooth widening dissolve)
// - crisp cyan-white Meta/OASIS optical boot pulse at visor seal
// - minimal classy spatial HUD calibration reticles & mesh sync telemetry
// Completely hidden (display: none) when idle; safe in headless Node tests.

export type VrVisorState = {
    active: boolean;
    // 0..1 opacity of the binocular lens rim vignette
    seal: number;
    // 0..1 intensity of the cyan-white optical boot wake pulse
    bootPulse: number;
    // 0..1 opacity of the minimal spatial HUD corners & sync telemetry
    hudOpacity: number;
    // 0..1 how far the binocular rim widens outward as it dissolves into live FPV
    widen: number;
    // 0..1 world materialization progress shown in the thin optical sync bar
    progress: number;
    // optional compact status line during materialization / prewarm hold
    status?: string;
};

const IDLE_STATE: VrVisorState = {
    active: false,
    seal: 0,
    bootPulse: 0,
    hudOpacity: 0,
    widen: 0,
    progress: 0,
    status: '',
};

const BINOCULAR_SVG = `
<svg class="vr-visor-svg" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
  <defs>
    <radialGradient id="vrLensSoftL" cx="35%" cy="50%" r="44%">
      <stop offset="68%" stop-color="#000" stop-opacity="0"/>
      <stop offset="88%" stop-color="#000" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#000" stop-opacity="1"/>
    </radialGradient>
    <radialGradient id="vrLensSoftR" cx="65%" cy="50%" r="44%">
      <stop offset="68%" stop-color="#000" stop-opacity="0"/>
      <stop offset="88%" stop-color="#000" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#000" stop-opacity="1"/>
    </radialGradient>
    <mask id="vrBinoMask">
      <rect x="0" y="0" width="1600" height="900" fill="#fff"/>
      <ellipse cx="520" cy="450" rx="495" ry="438" fill="#000" filter="url(#vrBlur)"/>
      <ellipse cx="1080" cy="450" rx="495" ry="438" fill="#000" filter="url(#vrBlur)"/>
      <rect x="460" y="42" width="680" height="816" rx="180" fill="#000" filter="url(#vrBlur)"/>
    </mask>
    <filter id="vrBlur" x="-15%" y="-15%" width="130%" height="130%">
      <feGaussianBlur stdDeviation="30"/>
    </filter>
    <filter id="vrRimSoft" x="-10%" y="-10%" width="120%" height="120%">
      <feGaussianBlur stdDeviation="6"/>
    </filter>
    <linearGradient id="vrRimGlow" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#8ae8ff" stop-opacity="0.24"/>
      <stop offset="50%" stop-color="#d6f6ff" stop-opacity="0.10"/>
      <stop offset="100%" stop-color="#35b6ff" stop-opacity="0.22"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="1600" height="900" fill="#03060b" mask="url(#vrBinoMask)"/>
  <path
    d="M 520 26 C 655 26 735 70 800 70 C 865 70 945 26 1080 26 C 1345 26 1566 218 1566 450 C 1566 682 1345 874 1080 874 C 945 874 865 824 800 824 C 735 824 655 874 520 874 C 255 874 34 682 34 450 C 34 218 255 26 520 26 Z"
    fill="none"
    stroke="url(#vrRimGlow)"
    stroke-width="6"
    filter="url(#vrRimSoft)"
  />
</svg>`;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export default class VrVisorOverlay {
    state: VrVisorState = { ...IDLE_STATE };
    root: HTMLDivElement | null = null;
    private rim: HTMLDivElement | null = null;
    private pulse: HTMLDivElement | null = null;
    private hud: HTMLDivElement | null = null;
    private barFill: HTMLDivElement | null = null;
    private statusEl: HTMLSpanElement | null = null;

    private ensureDom() {
        if (this.root) return true;
        if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
            return false;
        }
        const host =
            document.querySelector?.('#overlay') ||
            (document.body && typeof document.body.appendChild === 'function' ? document.body : null);
        if (!host || typeof host.appendChild !== 'function') return false;

        const root = document.createElement('div');
        root.className = 'vr-visor-overlay';
        root.setAttribute('aria-hidden', 'true');
        root.style.display = 'none';

        const rim = document.createElement('div');
        rim.className = 'vr-visor-rim';
        rim.innerHTML = BINOCULAR_SVG;

        const pulse = document.createElement('div');
        pulse.className = 'vr-visor-pulse';

        const hud = document.createElement('div');
        hud.className = 'vr-visor-hud';
        hud.innerHTML = `
            <span class="vr-corner vr-tl"></span>
            <span class="vr-corner vr-tr"></span>
            <span class="vr-corner vr-bl"></span>
            <span class="vr-corner vr-br"></span>
            <div class="vr-meta vr-meta-left">
                <i class="vr-dot"></i>
                <span>QUEST 3 · VR LINK</span>
            </div>
            <div class="vr-meta vr-meta-right">
                <span>NORDSCHLEIFE · 20.8 KM</span>
            </div>
            <div class="vr-sync">
                <span class="vr-sync-label">SPATIAL MESH SYNC</span>
                <div class="vr-sync-track"><div class="vr-sync-fill"></div></div>
            </div>
        `;

        root.appendChild(rim);
        root.appendChild(pulse);
        root.appendChild(hud);
        host.appendChild(root);

        this.root = root;
        this.rim = rim;
        this.pulse = pulse;
        this.hud = hud;
        this.barFill = hud.querySelector('.vr-sync-fill');
        this.statusEl = hud.querySelector('.vr-sync-label');
        return true;
    }

    setState(next: Partial<VrVisorState>) {
        const merged: VrVisorState = {
            ...this.state,
            ...next,
            seal: clamp01(next.seal ?? this.state.seal),
            bootPulse: clamp01(next.bootPulse ?? this.state.bootPulse),
            hudOpacity: clamp01(next.hudOpacity ?? this.state.hudOpacity),
            widen: clamp01(next.widen ?? this.state.widen),
            progress: clamp01(next.progress ?? this.state.progress),
        };
        this.state = merged;

        if (!merged.active) {
            if (this.root) {
                this.root.style.display = 'none';
                this.root.style.opacity = '0';
            }
            return;
        }
        if (!this.ensureDom() || !this.root) return;

        this.root.style.display = 'block';
        this.root.style.opacity = '1';

        if (this.rim) {
            const scale = 1 + merged.widen * 0.44;
            this.rim.style.opacity = String(merged.seal);
            this.rim.style.transform = `scale(${scale.toFixed(4)})`;
        }
        if (this.pulse) {
            const pScale = 0.78 + merged.bootPulse * 0.36;
            this.pulse.style.opacity = String(merged.bootPulse);
            this.pulse.style.transform = `scale(${pScale.toFixed(4)})`;
        }
        if (this.hud) {
            const hudScale = 1 + merged.widen * 0.12;
            this.hud.style.opacity = String(merged.hudOpacity);
            this.hud.style.transform = `scale(${hudScale.toFixed(4)})`;
        }
        if (this.barFill) {
            this.barFill.style.transform = `scaleX(${Math.max(0.04, merged.progress).toFixed(4)})`;
        }
        if (this.statusEl && merged.status) {
            this.statusEl.textContent = merged.status;
        }
    }

    hide() {
        this.state = { ...IDLE_STATE };
        if (this.root) {
            this.root.style.display = 'none';
            this.root.style.opacity = '0';
        }
        if (this.rim) {
            this.rim.style.opacity = '0';
            this.rim.style.transform = 'scale(1)';
        }
        if (this.pulse) {
            this.pulse.style.opacity = '0';
        }
        if (this.hud) {
            this.hud.style.opacity = '0';
        }
    }

    dispose() {
        this.hide();
        this.root?.remove?.();
        this.root = null;
        this.rim = null;
        this.pulse = null;
        this.hud = null;
        this.barFill = null;
        this.statusEl = null;
    }
}
