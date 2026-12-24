import { useId } from "react";

/**
 * EventTypeIcon — a distinct, lightly-realistic vector "logo" per messenger.
 *
 * Each glyph is inline SVG that tints to the caller's text color via
 * `currentColor` (crisp at any size, themeable in light/dark, no image assets).
 * They lean toward how each phenomenon actually looks rather than a flat symbol:
 *
 *   GRB  — a white-hot core with bipolar relativistic jets and a glow
 *   GW   — a binary inspiral (two bodies) radiating spacetime ripples
 *   FRB  — a bright point source with a radio burst fanning outward
 *   NU   — a neutrino track brightening to its interaction flash in a detector
 *   EP   — an X-ray point source with diffraction spikes inside an aperture
 *   OTHER/unknown — a glowing sparkle
 *
 * Gradient ids are suffixed with a per-instance useId so multiple icons on one
 * page never resolve each other's `url(#…)` references.
 */

interface Props {
  type: string;
  className?: string;
}

export function EventTypeIcon({ type, className = "w-5 h-5" }: Props) {
  // useId can contain ':', which is legal in an id but breaks url(#…); strip it.
  const uid = useId().replace(/:/g, "");
  switch ((type || "").toUpperCase()) {
    case "GRB":
      return <GrbIcon className={className} uid={uid} />;
    case "GW":
      return <GwIcon className={className} uid={uid} />;
    case "FRB":
      return <FrbIcon className={className} uid={uid} />;
    case "NU":
      return <NeutrinoIcon className={className} uid={uid} />;
    case "EP":
      return <XrayIcon className={className} uid={uid} />;
    default:
      return <OtherIcon className={className} uid={uid} />;
  }
}

type GlyphProps = { className?: string; uid: string };

// ─── Glyphs ──────────────────────────────────────────────────────────────────

/** Gamma-ray burst — glowing core with collimated bipolar jets. */
function GrbIcon({ className, uid }: GlyphProps) {
  const g = `grb-${uid}`;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={g}>
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="38%" stopColor="currentColor" stopOpacity="0.9" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* outer glow */}
      <circle cx="12" cy="12" r="11" fill={`url(#${g})`} opacity="0.5" />
      {/* bipolar relativistic jets */}
      <g fill="currentColor" opacity="0.92">
        <path d="M12 12 L10.1 1.6 Q12 3.8 13.9 1.6 Z" />
        <path d="M12 12 L10.1 22.4 Q12 20.2 13.9 22.4 Z" />
      </g>
      {/* hot core */}
      <circle cx="12" cy="12" r="4" fill={`url(#${g})`} />
      <circle cx="12" cy="12" r="1.7" fill="#ffffff" opacity="0.95" />
    </svg>
  );
}

/** Gravitational wave — a binary inspiral radiating spacetime ripples. */
function GwIcon({ className, uid }: GlyphProps) {
  const g = `gw-${uid}`;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={g}>
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
          <stop offset="60%" stopColor="currentColor" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.85" />
        </radialGradient>
      </defs>
      {/* radiating ripples */}
      <g fill="none" stroke="currentColor" strokeLinecap="round">
        <ellipse cx="12" cy="12" rx="10.2" ry="6.6" strokeWidth="1" opacity="0.28" />
        <ellipse cx="12" cy="12" rx="6.8" ry="4.3" strokeWidth="1.2" opacity="0.55" />
      </g>
      {/* the two inspiraling bodies */}
      <circle cx="8.6" cy="12" r="2.5" fill={`url(#${g})`} />
      <circle cx="15" cy="12" r="1.8" fill="currentColor" opacity="0.85" />
    </svg>
  );
}

/** Fast radio burst — a bright point source with the burst fanning outward. */
function FrbIcon({ className, uid }: GlyphProps) {
  const g = `frb-${uid}`;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={g}>
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="45%" stopColor="currentColor" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* burst fanning to the upper-right, fading with distance */}
      <g fill="none" stroke="currentColor" strokeLinecap="round">
        <path d="M6 12 A6 6 0 0 1 12 18" strokeWidth="1.7" opacity="0.85" />
        <path d="M6 9 A9 9 0 0 1 15 18" strokeWidth="1.5" opacity="0.55" />
        <path d="M6 6 A12 12 0 0 1 18 18" strokeWidth="1.3" opacity="0.3" />
      </g>
      {/* glowing source */}
      <circle cx="6" cy="18" r="5.5" fill={`url(#${g})`} opacity="0.7" />
      <circle cx="6" cy="18" r="2.4" fill="#ffffff" opacity="0.92" />
    </svg>
  );
}

/** Neutrino — a track brightening to its interaction flash inside a detector. */
function NeutrinoIcon({ className, uid }: GlyphProps) {
  const g = `nu-${uid}`;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
          <stop offset="65%" stopColor="currentColor" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>
      </defs>
      {/* detector volume */}
      <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.32" />
      {/* the neutrino track, brightening toward the hit */}
      <path d="M3.8 20.2 L16.4 7.6" stroke={`url(#${g})`} strokeWidth="2.1" strokeLinecap="round" />
      {/* interaction flash */}
      <circle cx="16.4" cy="7.6" r="3" fill="currentColor" opacity="0.4" />
      <circle cx="16.4" cy="7.6" r="1.6" fill="#ffffff" />
    </svg>
  );
}

/** Einstein Probe X-ray transient — a point source with diffraction spikes. */
function XrayIcon({ className, uid }: GlyphProps) {
  const g = `ep-${uid}`;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={g}>
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="32%" stopColor="currentColor" stopOpacity="0.9" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* aperture / optics rings */}
      <circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.4" />
      <circle cx="12" cy="12" r="5.4" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.22" />
      {/* glowing X-ray source */}
      <circle cx="12" cy="12" r="6.5" fill={`url(#${g})`} opacity="0.75" />
      {/* diffraction spikes */}
      <path
        d="M12 2.6v18.8M2.6 12h18.8"
        stroke="currentColor"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.5"
      />
      <circle cx="12" cy="12" r="2" fill="#ffffff" />
    </svg>
  );
}

/** Unknown / other — a glowing four-point sparkle. */
function OtherIcon({ className, uid }: GlyphProps) {
  const g = `oth-${uid}`;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={g}>
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="45%" stopColor="currentColor" stopOpacity="0.85" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="12" cy="12" r="9.5" fill={`url(#${g})`} opacity="0.45" />
      <path d="M12 3l1.9 6.3L20 11l-6.1 1.7L12 19l-1.9-6.3L4 11l6.1-1.7z" fill="currentColor" />
      <circle cx="12" cy="12" r="1.4" fill="#ffffff" />
    </svg>
  );
}
