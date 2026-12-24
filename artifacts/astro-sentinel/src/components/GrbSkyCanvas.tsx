import { useEffect, useRef } from "react";

/**
 * Decorative sky for the sign-in page.
 *
 * A slowly drifting star field in which, every few seconds, one transient
 * gently appears and fades: a long GRB, a short GRB, a gravitational-wave
 * merger, a neutrino track or a fast radio burst, each with a faint label.
 * Along the bottom edge a binned detector trace shows the gamma-ray side of it:
 * a noisy background that spikes when a GRB goes off — a cluster of narrow
 * pulses for a long burst, one sharp spike for a short one — with a dashed
 * trigger line at T0.
 *
 * Kept deliberately cheap and quiet: one 2D canvas, one requestAnimationFrame
 * loop (paused by the browser in a hidden tab), no shadowBlur, device-pixel
 * ratio capped at 1.5, star count scaled to the viewport, low alphas with soft
 * fades, and at most a couple of events on screen at once. With
 * prefers-reduced-motion it paints one still frame and never starts the loop.
 * Colours come from the theme's CSS variables and are re-read when the theme
 * class or palette on <html> changes.
 */

type Kind = "lgrb" | "sgrb" | "gw" | "nu" | "frb";

interface Star { x: number; y: number; r: number; a: number; tw: number; ph: number }
interface Ev { kind: Kind; x: number; y: number; t0: number; life: number; angle: number; size: number }
interface Spike { t: number; amp: number; rise: number; decay: number }
interface Marker { t: number; label: string }

const LIFE: Record<Kind, number> = { lgrb: 4600, sgrb: 2600, gw: 5600, nu: 3800, frb: 2800 };
const LABEL: Record<Kind, string> = {
  lgrb: "LONG GRB", sgrb: "SHORT GRB", gw: "GW MERGER", nu: "NEUTRINO", frb: "FRB",
};
// Relative frequency of each kind in the background.
const WEIGHTS: [Kind, number][] = [["lgrb", 0.28], ["sgrb", 0.2], ["gw", 0.2], ["nu", 0.16], ["frb", 0.16]];

const SOFT = 0.85;         // global dimmer on every event
const LC_STEP = 2;         // px per light-curve bin
const LC_BIN_MS = 30;      // ms per bin
const LC_HEIGHT = 42;      // px
const LC_MARGIN = 18;      // px from the bottom edge
const GW_INSPIRAL = 1900;  // ms

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const smooth = (x: number) => { const c = clamp01(x); return c * c * (3 - 2 * c); };
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const col = (hsl: string, a: number) => `hsl(${hsl} / ${Math.max(0, a).toFixed(3)})`;

/** Fast-rise, exponential-decay pulse with peak 1 at t = rise. */
function fred(t: number, rise: number, decay: number): number {
  if (t < 0) return 0;
  return t < rise ? t / rise : Math.exp(-(t - rise) / decay);
}

/** Soft in/out envelope over an event's life. */
function envelope(t: number, life: number, fadeIn = 300): number {
  return smooth(t / fadeIn) * (1 - smooth((t - life * 0.55) / (life * 0.45)));
}

function pickKind(): Kind {
  let r = Math.random();
  for (const [k, w] of WEIGHTS) { if ((r -= w) <= 0) return k; }
  return "lgrb";
}

function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  return {
    primary: cs.getPropertyValue("--primary").trim() || "178 52% 50%",
    fg: cs.getPropertyValue("--foreground").trim() || "0 0% 100%",
  };
}

export function GrbSkyCanvas({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const c = ctx;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let palette = readPalette();
    let w = 0, h = 0;
    let stars: Star[] = [];
    let events: Ev[] = [];
    let spikes: Spike[] = [];
    let markers: Marker[] = [];
    let lc: number[] = [];
    let lcLast = 0;            // time of the newest bin
    let bg = 0.12;             // background rate, slowly wandering
    let nextEvent = performance.now() + 900;
    let last = performance.now();
    let raf = 0;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvas!.getBoundingClientRect();
      w = rect.width; h = rect.height;
      canvas!.width = Math.round(w * dpr);
      canvas!.height = Math.round(h * dpr);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);

      const n = Math.min(240, Math.floor((w * h) / 6500));
      stars = Array.from({ length: n }, () => {
        const big = Math.random() < 0.08;
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          r: big ? 1.1 + Math.random() * 0.7 : 0.4 + Math.random() * 0.6,
          a: big ? 0.65 : 0.22 + Math.random() * 0.4,
          tw: 0.0006 + Math.random() * 0.0016,
          ph: Math.random() * Math.PI * 2,
        };
      });
      const len = Math.ceil(w / LC_STEP) + 2;
      lc = lc.length ? lc.slice(-len) : [];
      // Pre-fill history with background noise so the trace never starts flat.
      while (lc.length < len) lc.unshift(0.12 + (Math.random() + Math.random() + Math.random() - 1.5) * 0.04);
    }

    // ── Spawning ──────────────────────────────────────────────────────────
    function placement(): { x: number; y: number } {
      // Out of the card's central column, above the detector strip, and away
      // from whatever is already on screen.
      const keepOut = Math.min(280, w * 0.22);
      let best = { x: w * 0.15, y: h * 0.3 }, bestD = -1;
      for (let i = 0; i < 6; i++) {
        let x = rand(50, w - 50);
        if (w > 760 && Math.abs(x - w / 2) < keepOut) x = x < w / 2 ? x - keepOut : x + keepOut;
        x = Math.min(Math.max(x, 50), w - 50);
        const y = h * rand(0.12, 0.72);
        const d = events.reduce((m, e) => Math.min(m, Math.hypot(e.x - x, e.y - y)), Infinity);
        if (d > 220) return { x, y };
        if (d > bestD) { bestD = d; best = { x, y }; }
      }
      return best;
    }

    function spawn(now: number) {
      const kind = pickKind();
      const { x, y } = placement();
      events.push({ kind, x, y, t0: now, life: LIFE[kind], angle: Math.random() * Math.PI, size: rand(0.8, 1.2) });

      // Only the gamma-ray transients register on the detector trace.
      if (kind === "lgrb") {
        // Long GRB: several overlapping narrow pulses over ~1–2.5 s.
        const n = 3 + Math.floor(Math.random() * 5);
        const span = rand(900, 2400);
        for (let i = 0; i < n; i++) {
          const peak = i === 0 ? 0.55 : 0;
          spikes.push({
            t: now + (i === 0 ? 0 : Math.pow(Math.random(), 0.8) * span),
            amp: Math.max(peak, rand(0.25, 0.85)),
            rise: rand(25, 70),
            decay: rand(70, 260),
          });
        }
        markers.push({ t: now, label: "LONG GRB" });
      } else if (kind === "sgrb") {
        // Short GRB: one hard spike, sometimes a weak second one.
        spikes.push({ t: now, amp: rand(0.75, 1), rise: 12, decay: rand(35, 60) });
        if (Math.random() < 0.4) spikes.push({ t: now + rand(60, 140), amp: rand(0.25, 0.45), rise: 12, decay: 45 });
        markers.push({ t: now, label: "SHORT GRB" });
      }
    }

    // ── Light curve ───────────────────────────────────────────────────────
    function rateAt(t: number) {
      let v = 0;
      for (const s of spikes) v += s.amp * fred(t - s.t, s.rise, s.decay);
      return v;
    }

    function binValue(tEnd: number) {
      // Background: a slow random walk plus Poisson-like jitter per bin.
      bg += (0.12 - bg) * 0.02 + (Math.random() - 0.5) * 0.006;
      const noise = (Math.random() + Math.random() + Math.random() - 1.5) * 0.04;
      // Average the source over the bin so millisecond spikes are not missed.
      const tStart = tEnd - LC_BIN_MS;
      const src = (rateAt(tStart + LC_BIN_MS * 0.17) + rateAt(tStart + LC_BIN_MS * 0.5) + rateAt(tStart + LC_BIN_MS * 0.83)) / 3;
      return Math.max(0.02, bg + noise + src);
    }

    // ── Drawing ───────────────────────────────────────────────────────────
    function drawStars(now: number, dt: number) {
      // One fillStyle for the whole field; brightness goes through
      // globalAlpha, so no colour string is built or parsed per star. Small
      // stars are squares, which at this size look the same as circles.
      const drift = reduced ? 0 : dt * 0.0035;
      c.fillStyle = col(palette.fg, 1);
      for (const s of stars) {
        s.x += drift;
        if (s.x > w + 2) s.x -= w + 4;
        const tw = reduced ? 1 : 0.6 + 0.4 * Math.sin(now * s.tw + s.ph);
        c.globalAlpha = s.a * tw * 0.8;
        if (s.r < 0.9) {
          const d = s.r * 1.8;
          c.fillRect(s.x - d / 2, s.y - d / 2, d, d);
        } else {
          c.beginPath();
          c.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          c.fill();
        }
      }
      c.globalAlpha = 1;
    }

    function dot(x: number, y: number, r: number, style: string) {
      c.fillStyle = style;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }

    function glow(x: number, y: number, R: number, a: number) {
      if (a < 0.01) return;
      const g = c.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, col(palette.primary, a));
      g.addColorStop(1, col(palette.primary, 0));
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, R, 0, Math.PI * 2);
      c.fill();
    }

    function ring(x: number, y: number, r: number, a: number, dash?: number[]) {
      if (a < 0.01 || r <= 0) return;
      if (dash) c.setLineDash(dash);
      c.strokeStyle = col(palette.primary, a);
      c.lineWidth = 1;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.stroke();
      if (dash) c.setLineDash([]);
    }

    function jets(e: Ev, len: number, a: number) {
      if (a < 0.01) return;
      const dx = Math.cos(e.angle) * len, dy = Math.sin(e.angle) * len;
      c.lineWidth = 1.2;
      for (const s of [1, -1]) {
        const g = c.createLinearGradient(e.x, e.y, e.x + s * dx, e.y + s * dy);
        g.addColorStop(0, col(palette.fg, a));
        g.addColorStop(0.35, col(palette.primary, a * 0.75));
        g.addColorStop(1, col(palette.primary, 0));
        c.strokeStyle = g;
        c.beginPath();
        c.moveTo(e.x, e.y);
        c.lineTo(e.x + s * dx, e.y + s * dy);
        c.stroke();
      }
    }

    function label(e: Ev, env: number, dx = 16, dy = -16) {
      const a = 0.42 * env;
      if (a < 0.01) return;
      c.font = "500 9px 'JetBrains Mono', ui-monospace, monospace";
      c.fillStyle = col(palette.fg, a);
      const right = e.x + dx + 80 > w;
      c.textAlign = right ? "right" : "left";
      c.fillText(LABEL[e.kind], right ? e.x - dx : e.x + dx, e.y + dy);
      c.textAlign = "left";
    }

    function drawLongGrb(e: Ev, t: number, env: number) {
      const I = fred(t, 220, 1100);
      jets(e, e.size * (30 + 170 * easeOut(t / 1400)), 0.42 * Math.exp(-t / 1100) * SOFT);
      ring(e.x, e.y, e.size * (8 + t * 0.03), 0.2 * env * SOFT);
      glow(e.x, e.y, e.size * (12 + 26 * I), 0.32 * I * SOFT);
      dot(e.x, e.y, 1.3 + 1.8 * I, col(palette.fg, (0.25 + 0.5 * I) * env * SOFT));
      ring(e.x, e.y, 22 * e.size, 0.32 * smooth((t - 400) / 500) * env * SOFT, [3, 4]);
      label(e, env * smooth((t - 300) / 500));
    }

    function drawShortGrb(e: Ev, t: number, env: number) {
      const I = fred(t, 40, 240);
      jets(e, e.size * (16 + 80 * easeOut(t / 450)), 0.42 * Math.exp(-t / 380) * SOFT);
      ring(e.x, e.y, e.size * (6 + t * 0.045), 0.16 * env * SOFT);
      glow(e.x, e.y, e.size * (8 + 22 * I), 0.38 * I * SOFT);
      dot(e.x, e.y, 1.1 + 1.6 * I, col(palette.fg, (0.2 + 0.55 * I) * env * SOFT));
      // Short GRBs are coarsely localised: a wider circle.
      ring(e.x, e.y, 36 * e.size, 0.26 * smooth((t - 250) / 400) * env * SOFT, [2, 5]);
      label(e, env * smooth((t - 150) / 400), 20, -20);
    }

    function drawGw(e: Ev, t: number, env: number) {
      const T = GW_INSPIRAL;
      // Large, faint sky-localisation ellipse, as GW alerts come with.
      c.setLineDash([2, 6]);
      c.strokeStyle = col(palette.primary, 0.16 * env * SOFT);
      c.lineWidth = 1;
      c.beginPath();
      c.ellipse(e.x, e.y, 78 * e.size, 30 * e.size, e.angle, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);

      if (t < T) {
        // Inspiral: separation ∝ τ^(1/4), orbital phase ∝ τ^(5/8) — a chirp.
        const tau = 1 - t / T;
        const r = 2 + 14 * Math.pow(tau, 0.25) * e.size;
        const phi = -60 * Math.pow(tau, 0.625) + e.angle;
        const a = 0.6 * smooth(t / 400) * SOFT;
        const ox = Math.cos(phi) * r, oy = Math.sin(phi) * r * 0.55;
        dot(e.x + ox, e.y + oy, 1.6, col(palette.fg, a));
        dot(e.x - ox, e.y - oy, 1.3, col(palette.fg, a));
      } else {
        const tm = t - T;
        const I = fred(tm, 60, 500);
        glow(e.x, e.y, 10 + 18 * I, 0.3 * I * SOFT);
        dot(e.x, e.y, 1.6, col(palette.fg, (0.3 + 0.4 * I) * env * SOFT));
        // Ripples outward from the merger.
        for (const off of [0, 380, 760]) {
          const tt = tm - off;
          if (tt <= 0) continue;
          const p = tt / (e.life - T);
          ring(e.x, e.y, tt * 0.055, 0.22 * Math.pow(1 - clamp01(p), 1.6) * SOFT);
        }
      }
      label(e, env * smooth((t - 300) / 600), 22, -22);
    }

    function drawNeutrino(e: Ev, t: number, env: number) {
      // A muon track crossing the detector, hits lighting up along it, ending at
      // the reconstructed arrival direction.
      const len = 150 * e.size;
      const ux = Math.cos(e.angle), uy = Math.sin(e.angle);
      const ax = e.x - ux * len, ay = e.y - uy * len;
      const head = easeOut(t / 700);
      const trackA = 0.5 * env * SOFT;
      const nHits = 16;
      for (let i = 0; i <= nHits; i++) {
        const f = i / nHits;
        if (f > head) break;
        const age = (head - f) * 700;
        const a = trackA * (0.35 + 0.65 * Math.exp(-age / 500));
        dot(ax + ux * len * f, ay + uy * len * f, 1.1, col(palette.primary, a));
      }
      if (t < 900) glow(ax + ux * len * head, ay + uy * len * head, 9, 0.35 * (1 - t / 900) * SOFT);
      ring(e.x, e.y, 10 * e.size, 0.34 * smooth((t - 600) / 400) * env * SOFT, [2, 3]);
      label(e, env * smooth((t - 500) / 500));
    }

    function drawFrb(e: Ev, t: number, env: number) {
      // Millisecond flash, then the dispersion sweep: lower frequencies arrive
      // later, delay ∝ ν⁻², drawn as a curved streak revealed over time.
      const I = fred(t, 20, 140);
      glow(e.x, e.y, 6 + 16 * I, 0.4 * I * SOFT);
      dot(e.x, e.y, 1.2 + 1.4 * I, col(palette.fg, (0.25 + 0.55 * I) * env * SOFT));

      const reveal = easeOut(t / 900);
      const n = 24;
      c.beginPath();
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        if (u > reveal) break;
        const nu = 1 - 0.6 * u;                  // 1 → 0.4 (relative frequency)
        const delay = 1 / (nu * nu) - 1;         // 0 → ~5.25
        const px = e.x + 10 + delay * 9 * e.size;
        const py = e.y - 16 + u * 32 * e.size;
        if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.strokeStyle = col(palette.primary, 0.4 * env * SOFT);
      c.lineWidth = 1.2;
      c.stroke();
      label(e, env * smooth((t - 200) / 400), -14, -20);
    }

    function drawEvent(e: Ev, now: number) {
      const t = now - e.t0;
      const env = envelope(t, e.life);
      switch (e.kind) {
        case "lgrb": return drawLongGrb(e, t, env);
        case "sgrb": return drawShortGrb(e, t, env);
        case "gw": return drawGw(e, t, env);
        case "nu": return drawNeutrino(e, t, env);
        case "frb": return drawFrb(e, t, env);
      }
    }

    function drawLightCurve(now: number) {
      const base = h - LC_MARGIN;
      const frac = reduced ? 0 : clamp01((now - lcLast) / LC_BIN_MS);
      const n = lc.length;
      const xAt = (i: number) => w - (n - 1 - i + frac) * LC_STEP;
      const yAt = (v: number) => base - Math.min(v, 1.15) * LC_HEIGHT;

      // Stepped histogram, the way binned detector counts are plotted. The
      // outline is built once and reused for the fill.
      const edge = new Path2D();
      for (let i = 0; i < n; i++) {
        const x = xAt(i), y = yAt(lc[i]);
        if (i === 0) edge.moveTo(x, y); else edge.lineTo(x, y);
        edge.lineTo(x + LC_STEP, y);
      }
      const area = new Path2D(edge);
      area.lineTo(xAt(n - 1) + LC_STEP, base);
      area.lineTo(xAt(0), base);
      area.closePath();
      c.fillStyle = col(palette.primary, 0.07);
      c.fill(area);
      c.strokeStyle = col(palette.primary, 0.42);
      c.lineWidth = 1;
      c.stroke(edge);

      c.fillStyle = col(palette.fg, 0.08);
      c.fillRect(0, base, w, 1);

      // Trigger lines at each GRB's T0.
      c.font = "500 8px 'JetBrains Mono', ui-monospace, monospace";
      c.setLineDash([2, 3]);
      for (const m of markers) {
        if (m.t > lcLast) continue;
        const x = w - ((lcLast - m.t) / LC_BIN_MS + frac) * LC_STEP;
        const fadeIn = smooth((lcLast - m.t) / 400);
        c.strokeStyle = col(palette.fg, 0.16 * fadeIn);
        c.beginPath();
        c.moveTo(x, base);
        c.lineTo(x, base - LC_HEIGHT - 10);
        c.stroke();
        c.fillStyle = col(palette.fg, 0.32 * fadeIn);
        c.fillText(m.label, x + 4, base - LC_HEIGHT - 4);
      }
      c.setLineDash([]);
    }

    // ── Loop ──────────────────────────────────────────────────────────────
    function frame(now: number) {
      // Cap at ~60 fps: the motion is slow, and a 120 Hz display would
      // otherwise draw twice as often for no visible gain.
      if (now - last < 15) { raf = requestAnimationFrame(frame); return; }
      const dt = Math.min(now - last, 100);
      last = now;

      if (now >= nextEvent) {
        spawn(now);
        nextEvent = now + rand(3000, 5600);
      }
      events = events.filter(e => now - e.t0 < e.life);

      // Advance the light curve one bin at a time; after a hidden-tab pause
      // just resync rather than replaying the gap.
      if (now - lcLast > 1000) lcLast = now - LC_BIN_MS;
      while (now - lcLast >= LC_BIN_MS) {
        lcLast += LC_BIN_MS;
        lc.push(binValue(lcLast));
        lc.shift();
      }
      spikes = spikes.filter(s => lcLast - s.t < s.rise + s.decay * 10);
      const span = (w / LC_STEP + 40) * LC_BIN_MS;
      markers = markers.filter(m => lcLast - m.t < span);

      c.clearRect(0, 0, w, h);
      drawStars(now, dt);
      for (const e of events) drawEvent(e, now);
      drawLightCurve(now);
      raf = requestAnimationFrame(frame);
    }

    function paintStill() {
      c.clearRect(0, 0, w, h);
      drawStars(0, 0);
      drawLightCurve(0);
    }

    resize();
    const ro = new ResizeObserver(() => { resize(); if (reduced) paintStill(); });
    ro.observe(canvas);
    const mo = new MutationObserver(() => { palette = readPalette(); if (reduced) paintStill(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });

    if (reduced) paintStill();
    else raf = requestAnimationFrame(t => { last = t - 16; lcLast = t; frame(t); });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className={className} />;
}
