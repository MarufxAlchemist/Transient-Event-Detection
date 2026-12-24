import { useEffect, useId, useRef, useState } from 'react';
import type { AstroEvent } from '@workspace/api-client-react';
import { useTheme } from '@/lib/ThemeContext';

interface SkyMapProps {
  events: AstroEvent[];
  selectedEvent?: AstroEvent | null;
  onSelectEvent?: (event: AstroEvent) => void;
}

function aitoff(lonDeg: number, latDeg: number): [number, number] {
  const lon = (lonDeg * Math.PI) / 180;
  const lat = (latDeg * Math.PI) / 180;
  const cosLat = Math.cos(lat);
  const sinLat = Math.sin(lat);
  const cosLon2 = Math.cos(lon / 2);
  const sinLon2 = Math.sin(lon / 2);
  const alpha = Math.acos(Math.max(-1, Math.min(1, cosLat * cosLon2)));
  const sincAlpha = Math.abs(alpha) < 1e-9 ? 1 : Math.sin(alpha) / alpha;
  const x = (2 * cosLat * sinLon2) / sincAlpha;
  const y = sinLat / sincAlpha;
  return [x, y];
}

// The Aitoff projection above returns x in [-π, π] and y in [-π/2, π/2] — the
// bounding ellipse is 2:1. Normalise by those half-extents so the full sky fills
// the clip ellipse exactly. Dividing x by 2 and y by 1 (as this once did) scaled
// the sky ~π/2× too wide: the outer third on every side fell outside the clip
// ellipse and was silently cut off, taking any event near the ±180° edge with
// it. This is a uniform rescale, so plotted angular separations are unchanged.
const AITOFF_X_MAX = Math.PI;
const AITOFF_Y_MAX = Math.PI / 2;

function toSvg(ax: number, ay: number, W: number, H: number): [number, number] {
  const px = ((ax / AITOFF_X_MAX + 1) / 2) * W;
  const py = ((1 - ay / AITOFF_Y_MAX) / 2) * H;
  return [px, py];
}

// Physical-signal colours: gamma-ray = violet, X-ray = blue, radio = red,
// neutrino = cyan (Cherenkov), gravitational wave = amber/gold.
function getEventColor(type: string, isDark: boolean): string {
  if (isDark) {
    switch (type) {
      case 'GRB': return '#a78bfa'; // violet-400
      case 'GW':  return '#fbbf24'; // amber-400
      case 'FRB': return '#f87171'; // red-400
      case 'EP':  return '#60a5fa'; // blue-400
      case 'NU':  return '#22d3ee'; // cyan-400
      default:    return '#94a3b8'; // slate-400
    }
  } else {
    switch (type) {
      case 'GRB': return '#7c3aed'; // violet-600
      case 'GW':  return '#d97706'; // amber-600
      case 'FRB': return '#dc2626'; // red-600
      case 'EP':  return '#2563eb'; // blue-600
      case 'NU':  return '#0891b2'; // cyan-600
      default:    return '#64748b'; // slate-500
    }
  }
}

export function SkyMap({ events, selectedEvent, onSelectEvent }: SkyMapProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { isDark } = useTheme();

  // The clip path and glow filter are referenced by id. Two maps on one page
  // sharing those ids would both resolve to the first one's ellipse, clipping
  // the second map to the wrong shape, so each instance gets its own.
  // (useId can contain ':', which is legal in an id but awkward in a url(#...)
  // reference, so it is stripped.)
  const uid = useId().replace(/:/g, '');

  /**
   * The container's measured size, kept in state purely so that a resize
   * re-runs the drawing effect below.
   *
   * The map is drawn imperatively into a cleared <svg>, so nothing redraws it
   * on its own. Callers that change the box around it — the event page grows
   * the card when the map is enlarged — would otherwise leave the sky at the
   * size it happened to be measured at on mount, marooned inside a big empty
   * card.
   */
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      // Same size means same drawing — bail before touching state, so an
      // observer callback can never feed itself a render loop.
      setBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const svg = svgRef.current;
    const container = containerRef.current;
    if (!svg || !container) return;

    const CW = container.clientWidth || 600;
    const CH = container.clientHeight || 340;

    // Aitoff is a 2:1 projection. Fit that shape inside whatever box the card
    // gives us and centre it, rather than stretching the sky to the card's own
    // aspect ratio. A stretched graticule misstates the shape of the sky: the
    // apparent separation between two plotted events stops matching their real
    // angular separation, which is the one thing a localization map is for.
    const W = Math.min(CW, CH * 2);
    const H = W / 2;
    const ox = (CW - W) / 2;
    const oy = (CH - H) / 2;

    svg.setAttribute('viewBox', `0 0 ${CW} ${CH}`);
    svg.setAttribute('width', String(CW));
    svg.setAttribute('height', String(CH));

    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const ns = 'http://www.w3.org/2000/svg';

    // Everything below is drawn in projection coordinates (0..W, 0..H) and
    // shifted into place once by this group, so the geometry maths stays as it
    // was and only the framing changed.
    const root = document.createElementNS(ns, 'g');
    root.setAttribute('transform', `translate(${ox}, ${oy})`);

    // Theme-aware colours
    const colors = isDark ? {
      bg:       'hsl(220 55% 6%)',
      grid:     'hsl(220 40% 22%)',
      galactic: 'hsl(48 80% 35%)',
      ecliptic: 'hsl(200 80% 55%)',
      labels:   'hsl(215 20% 50%)',
      border:   'hsl(220 35% 22%)',
      legend:   'hsl(215 20% 60%)',
    } : {
      bg:       'hsl(38 40% 88%)',   // warm parchment
      grid:     'hsl(36 25% 68%)',   // tan grid lines
      galactic: 'hsl(32 65% 44%)',   // warm amber dashes
      ecliptic: 'hsl(196 55% 42%)',  // muted teal arc
      labels:   'hsl(30 25% 46%)',   // toasted brown labels
      border:   'hsl(36 28% 62%)',   // tan border
      legend:   'hsl(30 22% 40%)',   // warm brown legend
    };

    // Defs
    const defs = document.createElementNS(ns, 'defs');
    const clipId = `sky-clip-${uid}`;
    const glowId = `glow-${uid}`;
    const clip = document.createElementNS(ns, 'clipPath');
    clip.setAttribute('id', clipId);
    const clipEllipse = document.createElementNS(ns, 'ellipse');
    clipEllipse.setAttribute('cx', String(W / 2));
    clipEllipse.setAttribute('cy', String(H / 2));
    clipEllipse.setAttribute('rx', String(W / 2 - 2));
    clipEllipse.setAttribute('ry', String(H / 2 - 2));
    clip.appendChild(clipEllipse);
    defs.appendChild(clip);

    const filter = document.createElementNS(ns, 'filter');
    filter.setAttribute('id', glowId);
    filter.setAttribute('x', '-50%'); filter.setAttribute('y', '-50%');
    filter.setAttribute('width', '200%'); filter.setAttribute('height', '200%');
    const feBlur = document.createElementNS(ns, 'feGaussianBlur');
    feBlur.setAttribute('stdDeviation', isDark ? '2.5' : '1.5');
    feBlur.setAttribute('result', 'blur');
    const feMerge = document.createElementNS(ns, 'feMerge');
    const m1 = document.createElementNS(ns, 'feMergeNode'); m1.setAttribute('in', 'blur');
    const m2 = document.createElementNS(ns, 'feMergeNode'); m2.setAttribute('in', 'SourceGraphic');
    feMerge.appendChild(m1); feMerge.appendChild(m2);
    filter.appendChild(feBlur); filter.appendChild(feMerge);
    defs.appendChild(filter);

    // Radial gradient for the sky — gives the disc depth rather than a flat
    // fill: a touch brighter toward the centre, fading to near-black at the rim.
    const bgGradId = `sky-bg-${uid}`;
    const grad = document.createElementNS(ns, 'radialGradient');
    grad.setAttribute('id', bgGradId);
    grad.setAttribute('cx', '50%');
    grad.setAttribute('cy', '40%');
    grad.setAttribute('r', '72%');
    const gradStops: [string, string][] = isDark
      ? [['0%', 'hsl(221 58% 12%)'], ['55%', 'hsl(224 60% 7%)'], ['100%', 'hsl(230 65% 4%)']]
      : [['0%', 'hsl(42 50% 93%)'], ['100%', 'hsl(34 36% 80%)']];
    for (const [off, col] of gradStops) {
      const stop = document.createElementNS(ns, 'stop');
      stop.setAttribute('offset', off);
      stop.setAttribute('stop-color', col);
      grad.appendChild(stop);
    }
    defs.appendChild(grad);

    svg.appendChild(defs);
    svg.appendChild(root);

    // Sky group (clipped)
    const skyGroup = document.createElementNS(ns, 'g');
    skyGroup.setAttribute('clip-path', `url(#${clipId})`);

    // Background ellipse
    const bg = document.createElementNS(ns, 'ellipse');
    bg.setAttribute('cx', String(W / 2)); bg.setAttribute('cy', String(H / 2));
    bg.setAttribute('rx', String(W / 2 - 2)); bg.setAttribute('ry', String(H / 2 - 2));
    bg.setAttribute('fill', `url(#${bgGradId})`);
    skyGroup.appendChild(bg);

    // Starfield (dark mode only) — a scatter of faint stars for depth. Seeded
    // so the pattern is stable across redraws rather than twinkling on every
    // resize, and drawn under the graticule so the grid and events read over it.
    if (isDark) {
      let seed = 0x9e3779b9;
      const rand = () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed / 0x7fffffff;
      };
      const stars = document.createElementNS(ns, 'g');
      const rx = W / 2 - 3;
      const ry = H / 2 - 3;
      const starCount = Math.round(W / 4);
      for (let i = 0; i < starCount; i++) {
        // Uniform within the ellipse: sqrt keeps them from clumping at centre.
        const r = Math.sqrt(rand());
        const th = rand() * 2 * Math.PI;
        const sx = W / 2 + r * rx * Math.cos(th);
        const sy = H / 2 + r * ry * Math.sin(th);
        const star = document.createElementNS(ns, 'circle');
        star.setAttribute('cx', sx.toFixed(1));
        star.setAttribute('cy', sy.toFixed(1));
        star.setAttribute('r', (rand() * 0.8 + 0.25).toFixed(2));
        star.setAttribute('fill', rand() > 0.85 ? 'hsl(210 80% 85%)' : '#ffffff');
        star.setAttribute('opacity', (rand() * 0.45 + 0.12).toFixed(2));
        stars.appendChild(star);
      }
      skyGroup.appendChild(stars);
    }

    // Graticule grid
    const gridGroup = document.createElementNS(ns, 'g');
    gridGroup.setAttribute('stroke', colors.grid);
    gridGroup.setAttribute('stroke-width', '0.5');
    gridGroup.setAttribute('fill', 'none');
    for (let lon = -180; lon <= 180; lon += 30) {
      const pts: string[] = [];
      for (let lat = -90; lat <= 90; lat += 2) {
        const [ax, ay] = aitoff(lon, lat);
        const [px, py] = toSvg(ax, ay, W, H);
        pts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
      }
      const line = document.createElementNS(ns, 'polyline');
      line.setAttribute('points', pts.join(' '));
      gridGroup.appendChild(line);
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const pts: string[] = [];
      for (let lon = -180; lon <= 180; lon += 2) {
        const [ax, ay] = aitoff(lon, lat);
        const [px, py] = toSvg(ax, ay, W, H);
        pts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
      }
      const line = document.createElementNS(ns, 'polyline');
      line.setAttribute('points', pts.join(' '));
      gridGroup.appendChild(line);
    }
    skyGroup.appendChild(gridGroup);

    // Galactic plane
    const galPts: string[] = [];
    for (let l = 0; l <= 360; l += 2) {
      const lRad = (l * Math.PI) / 180;
      const raNGP = (192.85948 * Math.PI) / 180;
      const decNGP = (27.12825 * Math.PI) / 180;
      const lNCP = (122.93192 * Math.PI) / 180;
      const ra = raNGP + Math.atan2(Math.cos(lRad - lNCP), Math.sin(lRad - lNCP) * Math.sin(decNGP));
      const dec = Math.asin(Math.cos(lRad - lNCP) * Math.cos(decNGP));
      let lonDeg = (ra * 180) / Math.PI;
      if (lonDeg > 180) lonDeg -= 360;
      const [ax, ay] = aitoff(lonDeg, (dec * 180) / Math.PI);
      const [px, py] = toSvg(ax, ay, W, H);
      galPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
    }
    const galLine = document.createElementNS(ns, 'polyline');
    galLine.setAttribute('points', galPts.join(' '));
    galLine.setAttribute('stroke', colors.galactic);
    galLine.setAttribute('stroke-width', '1.5');
    galLine.setAttribute('fill', 'none');
    galLine.setAttribute('opacity', isDark ? '0.5' : '0.7');
    galLine.setAttribute('stroke-dasharray', '4 3');
    skyGroup.appendChild(galLine);

    // Ecliptic
    const eclPts: string[] = [];
    const eps = 23.439 * Math.PI / 180;
    for (let l = 0; l <= 360; l += 2) {
      const lRad = (l * Math.PI) / 180;
      const ra = Math.atan2(Math.sin(lRad) * Math.cos(eps), Math.cos(lRad));
      const dec = Math.asin(Math.sin(lRad) * Math.sin(eps));
      let lonDeg = (ra * 180) / Math.PI;
      if (lonDeg > 180) lonDeg -= 360;
      const [ax, ay] = aitoff(lonDeg, (dec * 180) / Math.PI);
      const [px, py] = toSvg(ax, ay, W, H);
      eclPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
    }
    const eclLine = document.createElementNS(ns, 'polyline');
    eclLine.setAttribute('points', eclPts.join(' '));
    eclLine.setAttribute('stroke', colors.ecliptic);
    eclLine.setAttribute('stroke-width', '1.5');
    eclLine.setAttribute('fill', 'none');
    eclLine.setAttribute('opacity', isDark ? '0.6' : '0.7');
    skyGroup.appendChild(eclLine);

    // RA/Dec labels
    const labelGroup = document.createElementNS(ns, 'g');
    labelGroup.setAttribute('font-family', 'JetBrains Mono, monospace');
    labelGroup.setAttribute('font-size', String(Math.max(9, W * 0.015)));
    labelGroup.setAttribute('fill', colors.labels);
    labelGroup.setAttribute('text-anchor', 'middle');
    for (let lon = -150; lon <= 180; lon += 30) {
      const [ax, ay] = aitoff(lon, 0);
      const [px, py] = toSvg(ax, ay, W, H);
      const label = document.createElementNS(ns, 'text');
      label.textContent = `${lon < 0 ? lon + 360 : lon}°`;
      label.setAttribute('x', String(px));
      label.setAttribute('y', String(py + 12));
      labelGroup.appendChild(label);
    }
    for (const lat of [-60, -30, 30, 60]) {
      const [ax, ay] = aitoff(0, lat);
      const [px, py] = toSvg(ax, ay, W, H);
      const label = document.createElementNS(ns, 'text');
      label.textContent = `${lat > 0 ? '+' : ''}${lat}°`;
      label.setAttribute('x', String(px - 4));
      label.setAttribute('y', String(py + 3));
      labelGroup.appendChild(label);
    }
    skyGroup.appendChild(labelGroup);

    // Events
    const eventGroup = document.createElementNS(ns, 'g');
    events.forEach(event => {
      // An event with no reported position cannot be plotted. Skipping is the
      // honest behaviour — a null coordinate would coerce to 0 and draw the
      // event at (0, 0), which is a real place on the sky.
      if (event.ra == null || event.dec == null) return;
      const lon = event.ra > 180 ? event.ra - 360 : event.ra;
      const lat = event.dec;
      if (lat < -90 || lat > 90) return;
      const [ax, ay] = aitoff(lon, lat);
      const [px, py] = toSvg(ax, ay, W, H);
      const color = getEventColor(event.eventType, isDark);
      const isSelected = selectedEvent?.id === event.id;

      const g = document.createElementNS(ns, 'g');
      g.setAttribute('data-id', event.id);
      g.style.cursor = 'pointer';

      if (isSelected) {
        const ring = document.createElementNS(ns, 'circle');
        ring.setAttribute('cx', String(px)); ring.setAttribute('cy', String(py));
        ring.setAttribute('r', '12');
        ring.setAttribute('fill', 'none');
        ring.setAttribute('stroke', color);
        ring.setAttribute('stroke-width', '1.5');
        ring.setAttribute('opacity', '0.5');
        g.appendChild(ring);
        const ring2 = document.createElementNS(ns, 'circle');
        ring2.setAttribute('cx', String(px)); ring2.setAttribute('cy', String(py));
        ring2.setAttribute('r', '7');
        ring2.setAttribute('fill', 'none');
        ring2.setAttribute('stroke', color);
        ring2.setAttribute('stroke-width', '2');
        ring2.setAttribute('opacity', '0.9');
        g.appendChild(ring2);
      }

      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', String(px)); dot.setAttribute('cy', String(py));
      dot.setAttribute('r', isSelected ? '5' : '3.5');
      dot.setAttribute('fill', color);
      dot.setAttribute('opacity', isSelected ? '1' : '0.85');
      dot.setAttribute('filter', `url(#${glowId})`);
      g.appendChild(dot);

      const title = document.createElementNS(ns, 'title');
      title.textContent = `${event.eventId} (${event.eventType})\nRA: ${event.ra.toFixed(2)}°  Dec: ${event.dec.toFixed(2)}°\n${event.observatory}`;
      g.appendChild(title);

      g.addEventListener('click', () => onSelectEvent?.(event));
      eventGroup.appendChild(g);
    });
    skyGroup.appendChild(eventGroup);
    root.appendChild(skyGroup);

    // Oval border — a soft outer halo behind a crisp rim, so the disc reads as
    // a lit object against the page rather than a flat cut-out.
    if (isDark) {
      const halo = document.createElementNS(ns, 'ellipse');
      halo.setAttribute('cx', String(W / 2)); halo.setAttribute('cy', String(H / 2));
      halo.setAttribute('rx', String(W / 2 - 2)); halo.setAttribute('ry', String(H / 2 - 2));
      halo.setAttribute('fill', 'none');
      halo.setAttribute('stroke', 'hsl(210 90% 60%)');
      halo.setAttribute('stroke-width', '2.5');
      halo.setAttribute('opacity', '0.25');
      halo.setAttribute('filter', `url(#${glowId})`);
      root.appendChild(halo);
    }
    const border = document.createElementNS(ns, 'ellipse');
    border.setAttribute('cx', String(W / 2)); border.setAttribute('cy', String(H / 2));
    border.setAttribute('rx', String(W / 2 - 2)); border.setAttribute('ry', String(H / 2 - 2));
    border.setAttribute('fill', 'none');
    border.setAttribute('stroke', colors.border);
    border.setAttribute('stroke-width', '1.5');
    root.appendChild(border);

    // Legend — a rounded backing pill keeps the labels legible over whatever
    // part of the sky sits behind them.
    const legendY = H - 16;
    const legendPill = document.createElementNS(ns, 'rect');
    legendPill.setAttribute('x', String(W * 0.2));
    legendPill.setAttribute('y', String(legendY - 11));
    legendPill.setAttribute('width', String(W * 0.52));
    legendPill.setAttribute('height', '22');
    legendPill.setAttribute('rx', '11');
    legendPill.setAttribute('fill', isDark ? 'hsl(224 55% 6% / 0.65)' : 'hsl(38 40% 90% / 0.7)');
    legendPill.setAttribute('stroke', colors.border);
    legendPill.setAttribute('stroke-width', '0.75');
    root.appendChild(legendPill);
    const legendItems = isDark
      ? [
          { type: 'GRB', color: '#a78bfa', x: W * 0.25 },
          { type: 'GW',  color: '#fbbf24', x: W * 0.45 },
          { type: 'FRB', color: '#f87171', x: W * 0.65 },
        ]
      : [
          { type: 'GRB', color: '#7c3aed', x: W * 0.25 },
          { type: 'GW',  color: '#d97706', x: W * 0.45 },
          { type: 'FRB', color: '#dc2626', x: W * 0.65 },
        ];
    legendItems.forEach(({ type, color, x }) => {
      const lg = document.createElementNS(ns, 'g');
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', String(x)); dot.setAttribute('cy', String(legendY));
      dot.setAttribute('r', '4'); dot.setAttribute('fill', color);
      lg.appendChild(dot);
      const lbl = document.createElementNS(ns, 'text');
      lbl.textContent = type;
      lbl.setAttribute('x', String(x + 8)); lbl.setAttribute('y', String(legendY + 4));
      lbl.setAttribute('font-family', 'JetBrains Mono, monospace');
      lbl.setAttribute('font-size', '10');
      lbl.setAttribute('fill', colors.legend);
      lg.appendChild(lbl);
      root.appendChild(lg);
    });

  }, [events, selectedEvent, onSelectEvent, isDark, box, uid]);

  return (
    <div ref={containerRef} className="w-full h-full">
      <svg ref={svgRef} className="w-full h-full" />
    </div>
  );
}
