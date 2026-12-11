/**
 * satellite-coverage.ts — Multi-satellite GRB detection coverage
 * ---------------------------------------------------------------------------
 * Builds a coverage table showing which instruments detected a given event,
 * sourced from:
 *   1. GCN Circulars already in the database (primary source — covers all
 *      instruments including Konus-Wind, INTEGRAL, optical, radio, etc.)
 *   2. HEASARC public VO API — no API key required. Tables: fermigtrig
 *      (Fermi GBM), swiftgrb (Swift BAT). Queried only when ra/dec are known,
 *      with a 3-second timeout; failures are non-fatal.
 *
 * Archive access without API keys:
 *   - GCN Circulars (primary)
 *   - HEASARC/Fermi GBM catalog (fermigtrig)
 *   - HEASARC/Swift BAT GRB catalog (swiftgrb)
 *   - IPN catalog (ipn_locat)
 *
 * Archives that require registration/keys (but are covered by GCN Circulars):
 *   - Konus-Wind raw data (Ioffe Institute) — always reports via GCN
 *   - INTEGRAL ISDC science windows — reports via GCN
 *   - MeerKAT/VLA/ATCA raw archives — reports via GCN
 *   - AstroSat CZTI — reports via GCN
 */

// ─── Band definitions ─────────────────────────────────────────────────────────

export const BANDS = [
  { id: "gamma",      label: "Gamma-ray",         wavelengthRange: "< 100 keV, MeV–GeV",  color: "amber"  },
  { id: "hard-xray",  label: "Hard X-ray",         wavelengthRange: "10–300 keV",           color: "red"    },
  { id: "soft-xray",  label: "Soft X-ray",         wavelengthRange: "0.1–10 keV",           color: "blue"   },
  { id: "uv-optical", label: "UV / Optical",        wavelengthRange: "100–900 nm",           color: "violet" },
  { id: "radio",      label: "Radio / mm",          wavelengthRange: "0.1–300 GHz",          color: "cyan"   },
  { id: "gw",         label: "Gravitational Wave",  wavelengthRange: "10–10000 Hz",          color: "emerald"},
  { id: "neutrino",   label: "Neutrino",            wavelengthRange: "TeV–PeV",              color: "indigo" },
] as const;

export type BandId = (typeof BANDS)[number]["id"];

// ─── Satellite database ───────────────────────────────────────────────────────

interface SatelliteDef {
  id: string;
  name: string;
  mission: string;
  band: BandId;
  energyRange: string;
  type: "space" | "ground";
  /** Match circular SUBJECT (case-insensitive substring). */
  subjectKeywords: string[];
  /** Match circular BODY (case-insensitive substring). */
  bodyKeywords: string[];
  /** HEASARC VO Cone Search table name, if applicable. */
  heasarcTable?: string;
  /** Public data archive URL (no key required). */
  dataUrl?: string;
  /** Explanation of why a non-detection is scientifically expected. */
  whyNotNote: string;
}

export const SATELLITES: SatelliteDef[] = [
  // ── Gamma-ray ────────────────────────────────────────────────────────────
  {
    id: "fermi-gbm",
    name: "Fermi GBM",
    mission: "Fermi",
    band: "gamma",
    energyRange: "8 keV – 40 MeV",
    type: "space",
    // Real circulars spell it "Fermi GBM", "Fermi-GBM" and "Fermi/GBM" — the
    // hyphen form is frequent (185 subjects), so all three are listed.
    subjectKeywords: ["fermi gbm", "fermi-gbm", "fermi/gbm", "gbm detection", "gbm trigger", "gbm grb"],
    bodyKeywords: ["fermi gbm", "fermi-gbm", "fermi/gbm", "gbm trigger", "gbm detection"],
    heasarcTable: "fermigtrig",
    whyNotNote: "May be occulted by Earth, in SAA passage, or GRB outside the 2π sr field of view.",
  },
  {
    id: "fermi-lat",
    name: "Fermi LAT",
    mission: "Fermi",
    band: "gamma",
    energyRange: "20 MeV – 300 GeV",
    type: "space",
    // "Fermi-LAT" (hyphen) is by far the dominant spelling in real circulars
    // (527 subjects vs. 40 for "Fermi LAT"); without it, LAT reports are missed.
    subjectKeywords: ["fermi-lat", "fermi lat", "fermi/lat", "lat detection", "lat observation", "lat grb"],
    bodyKeywords: ["fermi-lat", "fermi lat", "fermi/lat", "lat detection", "lat observation"],
    whyNotNote: "LAT detects only the highest-energy GRBs; most are below its threshold or outside the FoV.",
  },
  {
    id: "konus-wind",
    name: "Konus-Wind",
    mission: "Wind",
    band: "gamma",
    energyRange: "20 keV – 15 MeV",
    type: "space",
    subjectKeywords: ["konus-wind", "konus wind", "konus/wind"],
    bodyKeywords: ["konus-wind", "konus wind", "konus/wind"],
    dataUrl: "https://www.ioffe.ru/LEA/GRBs/",
    whyNotNote: "Konus-Wind has near-omnidirectional coverage; non-detection suggests very low fluence or a data gap. Raw data requires contacting Ioffe Institute; detections appear as GCN Circulars.",
  },
  {
    id: "integral-spi",
    name: "INTEGRAL SPI-ACS",
    mission: "INTEGRAL",
    band: "gamma",
    energyRange: "80 keV – 10 MeV",
    type: "space",
    subjectKeywords: ["integral/spi", "spi-acs", "spi acs", "integral spi"],
    bodyKeywords: ["integral/spi", "spi-acs", "spi acs"],
    whyNotNote: "SPI-ACS is part of the IPN; non-detection means the burst was below its threshold or in a data gap.",
  },
  {
    id: "svom-grm",
    name: "SVOM GRM",
    mission: "SVOM",
    band: "gamma",
    energyRange: "15 keV – 5 MeV",
    type: "space",
    subjectKeywords: ["svom grm", "svom/grm", "grm detection", "grm grb"],
    bodyKeywords: ["svom grm", "svom/grm", "grm detection"],
    whyNotNote: "SVOM GRM has ~2 sr instantaneous FoV; GRB may have been outside field or occurred during an operational gap.",
  },
  {
    id: "gecam",
    name: "GECAM",
    mission: "GECAM",
    band: "gamma",
    energyRange: "15 keV – 6 MeV",
    type: "space",
    // Real subjects use "GECAM", "GECAM-A", "GECAM-B", "GECAM-C" — the bare
    // "gecam" substring catches them all.
    subjectKeywords: ["gecam"],
    bodyKeywords: ["gecam"],
    whyNotNote: "GECAM's paired satellites give near-all-sky coverage; non-detection suggests the burst was below threshold or one satellite was in a data gap.",
  },
  {
    id: "ipn",
    name: "IPN (Interplanetary Network)",
    mission: "IPN",
    band: "gamma",
    energyRange: "~15 keV – 10 MeV (network)",
    type: "space",
    // In this archive IPN appears only as genuine IPN: "IPN triangulation",
    // "IPN/RXTE", "IPN-BAT". The bare substring is safe and the dominant form.
    subjectKeywords: ["ipn triangulation", "ipn/", "ipn-", "interplanetary network"],
    bodyKeywords: ["ipn triangulation", "interplanetary network"],
    dataUrl: "https://heasarc.gsfc.nasa.gov/W3Browse/all/ipngrb.html",
    whyNotNote: "The IPN localizes a burst by triangulating arrival times across widely separated spacecraft; it reports only events seen by at least two of them.",
  },
  // ── Hard X-ray ───────────────────────────────────────────────────────────
  {
    id: "swift-bat",
    name: "Swift BAT",
    mission: "Swift",
    band: "hard-xray",
    energyRange: "15–150 keV",
    type: "space",
    subjectKeywords: ["swift-bat", "swift bat", "swift/bat", "bat trigger", "bat detection", "bat grb", "swift detection"],
    bodyKeywords: ["swift-bat", "swift bat", "swift/bat", "bat trigger", "bat detection"],
    heasarcTable: "swiftgrb",
    dataUrl: "https://www.swift.ac.uk/archive/",
    whyNotNote: "Swift BAT has a 1.4 sr partial-coded FoV; GRB may have been outside the coded field or occurred during a spacecraft slew.",
  },
  {
    id: "integral-ibis",
    name: "INTEGRAL IBIS",
    mission: "INTEGRAL",
    band: "hard-xray",
    energyRange: "15 keV – 10 MeV",
    type: "space",
    subjectKeywords: ["integral/ibis", "ibis detection", "integral ibis", "ibas alert", "integral ibas"],
    bodyKeywords: ["integral/ibis", "ibis detection", "ibas alert"],
    dataUrl: "https://www.isdc.unige.ch/integral/ibas/",
    whyNotNote: "INTEGRAL IBIS has an ~8° FoV (FWHM); GRB must be within the coded aperture to trigger.",
  },
  {
    id: "calet-cgbm",
    name: "CALET CGBM",
    mission: "CALET",
    band: "hard-xray",
    energyRange: "7–1000 keV",
    type: "space",
    subjectKeywords: ["calet cgbm", "cgbm detection", "calet detection", "calet/gbm", "calet grb"],
    bodyKeywords: ["calet", "cgbm detection", "calet detection", "calet/gbm"],
    whyNotNote: "CALET CGBM has ~2π sr coverage; non-detection typically means the GRB was below the threshold or during a data gap.",
  },
  {
    id: "astrosat-czti",
    name: "AstroSat CZTI",
    mission: "AstroSat",
    band: "hard-xray",
    energyRange: "20–200 keV",
    type: "space",
    subjectKeywords: ["astrosat czti", "astrosat/czti", "czti detection", "astrosat grb"],
    bodyKeywords: ["astrosat czti", "astrosat/czti", "czti detection"],
    whyNotNote: "AstroSat CZTI has ~8 sr effective FoV; non-detection indicates the burst was below its sensitivity for this direction.",
  },
  {
    id: "insight-hxmt",
    name: "Insight-HXMT",
    mission: "Insight-HXMT",
    band: "hard-xray",
    energyRange: "1–250 keV",
    type: "space",
    subjectKeywords: ["insight-hxmt", "insight hxmt", "hxmt detection", "hxmt grb"],
    bodyKeywords: ["insight-hxmt", "insight hxmt", "hxmt detection"],
    whyNotNote: "Insight-HXMT has near-omnidirectional high-energy coverage; non-detection suggests the burst was below its threshold.",
  },
  {
    id: "svom-eclairs",
    name: "SVOM ECLAIRs",
    mission: "SVOM",
    band: "hard-xray",
    energyRange: "4–150 keV",
    type: "space",
    // ECLAIRs is SVOM's onboard GRB trigger instrument, so a generic
    // "SVOM detection/trigger/alert of a burst" circular is attributed here —
    // but NOT "SVOM/COLIBRÍ", "SVOM/C-GFT" or "SVOM/VT", which are the optical
    // follow-up telescopes matched under Optical below.
    subjectKeywords: ["eclairs", "svom eclairs", "svom/eclairs", "eclairs detection", "svom detection", "svom trigger", "svom alert"],
    bodyKeywords: ["eclairs", "svom eclairs", "svom/eclairs"],
    whyNotNote: "ECLAIRs is the SVOM trigger instrument with a ~2 sr FoV; GRB may have been outside field.",
  },
  {
    id: "maxi-gsc",
    name: "MAXI/GSC",
    mission: "MAXI",
    band: "hard-xray",
    energyRange: "2–30 keV",
    type: "space",
    // NOT bare "maxi": it matches the ordinary word "maximum" (a real circular,
    // "...tentative maximum of a possible SN", was wrongly credited to MAXI).
    // The qualified forms below only match the instrument.
    subjectKeywords: ["maxi/gsc", "maxi gsc", "maxi-gsc", "maxi/", "maxi detection", "maxi trigger"],
    bodyKeywords: ["maxi/gsc", "maxi gsc", "maxi detection"],
    whyNotNote: "MAXI scans the full sky every 90 minutes; a GRB may occur between scans or during a data gap near the SAA.",
  },
  {
    id: "nustar",
    name: "NuSTAR",
    mission: "NuSTAR",
    band: "hard-xray",
    energyRange: "3–79 keV",
    type: "space",
    subjectKeywords: ["nustar"],
    bodyKeywords: ["nustar"],
    whyNotNote: "NuSTAR is a narrow-field ToO follow-up telescope; it observes hard X-ray afterglows days after the trigger, subject to scheduling.",
  },
  // ── Soft X-ray ───────────────────────────────────────────────────────────
  {
    id: "swift-xrt",
    name: "Swift XRT",
    mission: "Swift",
    band: "soft-xray",
    energyRange: "0.3–10 keV",
    type: "space",
    subjectKeywords: ["swift-xrt", "swift xrt", "xrt afterglow", "xrt detection", "xrt observation", "xrt position"],
    bodyKeywords: ["swift-xrt", "swift xrt", "xrt afterglow", "xrt detection", "xrt observation"],
    dataUrl: "https://www.swift.ac.uk/xrt_positions/",
    whyNotNote: "Swift XRT is a follow-up instrument that slews to the BAT position; it only observes if BAT triggered or a ToO was submitted.",
  },
  {
    id: "ep-wxt",
    name: "Einstein Probe WXT",
    mission: "Einstein Probe",
    band: "soft-xray",
    energyRange: "0.5–4 keV",
    type: "space",
    // WXT is the wide-field TRIGGER instrument, so it must be named explicitly.
    // The bare "einstein probe" keyword was too broad — it credited WXT with a
    // circular whose subject was "...Follow-up X-ray Telescope (FXT) Detection",
    // i.e. an FXT follow-up on a burst WXT never triggered.
    subjectKeywords: ["ep-wxt", "ep wxt", "ep/wxt", "einstein probe wxt", "wxt detection", "wxt trigger"],
    bodyKeywords: ["ep-wxt", "ep wxt", "ep/wxt", "wxt detection"],
    whyNotNote: "EP WXT has a 3600 deg² lobster-eye FoV; non-detection means the GRB direction was not in the FoV at trigger time.",
  },
  {
    id: "ep-fxt",
    name: "Einstein Probe FXT",
    mission: "Einstein Probe",
    band: "soft-xray",
    energyRange: "0.3–10 keV",
    type: "space",
    // FXT is EP's narrow-field follow-up X-ray telescope. Real subjects name it
    // as "FXT", "(FXT)", "Follow-up X-ray Telescope", or describe follow-up of
    // "Einstein Probe X-ray data" — all attributed here rather than to WXT.
    subjectKeywords: [
      "ep fxt", "ep-fxt", "ep/fxt", "fxt observation", "fxt detection", "(fxt)",
      "follow-up x-ray telescope", "einstein probe x-ray", "einstein probe follow-up",
    ],
    bodyKeywords: ["ep fxt", "ep-fxt", "ep/fxt", "fxt observation"],
    whyNotNote: "EP FXT is a narrow-field follow-up instrument; it only observes when triggered by WXT or another alert.",
  },
  {
    id: "chandra",
    name: "Chandra",
    mission: "Chandra",
    band: "soft-xray",
    energyRange: "0.5–10 keV",
    type: "space",
    subjectKeywords: ["chandra", "chandra detection", "chandra observation", "chandra x-ray"],
    bodyKeywords: ["chandra detection", "chandra observation", "chandra x-ray observatory"],
    whyNotNote: "Chandra is a ToO follow-up instrument; it typically observes X-ray afterglows days after the trigger, subject to scheduling.",
  },
  {
    id: "xmm-newton",
    name: "XMM-Newton",
    mission: "XMM-Newton",
    band: "soft-xray",
    energyRange: "0.1–15 keV",
    type: "space",
    subjectKeywords: ["xmm-newton", "xmm newton", "xmm observation", "xmm detection"],
    bodyKeywords: ["xmm-newton", "xmm newton", "xmm observation"],
    whyNotNote: "XMM-Newton is a ToO follow-up instrument; it typically observes X-ray afterglows days to weeks after trigger.",
  },
  // ── UV / Optical ─────────────────────────────────────────────────────────
  {
    id: "swift-uvot",
    name: "Swift UVOT",
    mission: "Swift",
    band: "uv-optical",
    energyRange: "170–650 nm",
    type: "space",
    subjectKeywords: ["uvot", "swift uvot", "uvot detection", "uvot observation", "uvot afterglow"],
    bodyKeywords: ["uvot", "swift uvot", "uvot detection", "uvot afterglow"],
    dataUrl: "https://www.swift.ac.uk/uvot_archived_obs/",
    whyNotNote: "Swift UVOT slews to the BAT position; it only observes if BAT triggered. High-z GRBs may be undetectable due to Lyman-α forest absorption.",
  },
  {
    id: "optical",
    name: "Optical follow-up",
    mission: "Various",
    band: "uv-optical",
    energyRange: "300–1000 nm",
    type: "ground",
    // Generic optical phrasing PLUS the named ground facilities that recur in
    // this archive: SVOM's optical telescopes (COLIBRÍ/C-GFT/VT), GOTO, and
    // MASTER-Net. COLIBRÍ carries an accented í, so both spellings are listed.
    subjectKeywords: [
      "optical afterglow", "optical counterpart", "optical transient", "optical detection",
      "optical observation", "optical upper limit", "colibri", "colibrí", "c-gft", "svom/vt",
      "goto", "master-net",
    ],
    bodyKeywords: [
      "optical afterglow", "optical counterpart", "r-band", "i-band", "z-band", "white light",
      "r magnitude", "i magnitude", "photometric redshift", "colibri", "colibrí",
    ],
    whyNotNote: "Ground-based optical follow-up requires clear skies, accessibility above horizon, and telescopes pointing within hours–days of the trigger.",
  },
  // ── Radio ────────────────────────────────────────────────────────────────
  {
    id: "vla",
    name: "VLA",
    mission: "VLA",
    band: "radio",
    energyRange: "1–50 GHz",
    type: "ground",
    subjectKeywords: ["vla", "very large array", "vla detection", "vla observation", "vla radio"],
    bodyKeywords: ["vla", "very large array", "vla detection", "vla observation"],
    whyNotNote: "Radio afterglows appear days to weeks after the GRB; some GRBs have intrinsically faint radio counterparts.",
  },
  {
    id: "atca",
    name: "ATCA",
    mission: "ATCA",
    band: "radio",
    energyRange: "1–100 GHz",
    type: "ground",
    subjectKeywords: ["atca", "australia telescope", "atca detection", "atca observation"],
    bodyKeywords: ["atca", "australia telescope compact array", "atca detection"],
    whyNotNote: "Radio afterglows require favorable sky position (southern hemisphere for ATCA) and are often faint.",
  },
  {
    id: "meerkat",
    name: "MeerKAT",
    mission: "MeerKAT",
    band: "radio",
    energyRange: "0.9–3.5 GHz",
    type: "ground",
    subjectKeywords: ["meerkat", "meer kat", "meerkat detection"],
    bodyKeywords: ["meerkat", "meer kat", "meerkat detection"],
    whyNotNote: "Radio afterglows are time-variable; MeerKAT coverage depends on scheduling and sky position.",
  },
  {
    id: "ami-la",
    name: "AMI-LA",
    mission: "AMI",
    band: "radio",
    energyRange: "15.5 GHz",
    type: "ground",
    subjectKeywords: ["ami-la", "ami la", "ami detection", "ami observation", "ami radio"],
    bodyKeywords: ["ami-la", "ami la", "ami detection", "ami observation"],
    whyNotNote: "AMI-LA provides rapid early-time radio follow-up for northern-hemisphere GRBs.",
  },
  {
    id: "radio",
    name: "Radio follow-up",
    mission: "Various",
    band: "radio",
    energyRange: "0.1–300 GHz",
    type: "ground",
    // Generic radio/mm phrasing plus named mm/submm interferometers (NOEMA,
    // SMA) that report detections without the word "radio" in the subject.
    subjectKeywords: [
      "radio afterglow", "radio counterpart", "radio detection", "radio observation",
      "noema", "sma detection", "sma observation", "alma",
    ],
    bodyKeywords: ["radio afterglow", "radio counterpart", "sub-mm", "submillimeter", "millimeter", "radio detection"],
    whyNotNote: "Radio afterglows peak days to months post-burst. Interstellar scintillation can suppress early-time radio flux.",
  },
  // ── Gravitational Wave ───────────────────────────────────────────────────
  {
    id: "ligo",
    name: "LIGO",
    mission: "LIGO",
    band: "gw",
    energyRange: "10–5000 Hz",
    type: "ground",
    subjectKeywords: ["ligo", "ligo detection", "ligo/virgo", "ligo-virgo"],
    bodyKeywords: ["ligo", "ligo detection", "gravitational wave detection"],
    dataUrl: "https://gwosc.org/",
    whyNotNote: "LIGO detects GW from compact binary mergers; most GRBs are collapsar events (long GRBs) with no detectable GW signal. Short GRBs from BNS/NSBH mergers are the primary targets.",
  },
  {
    id: "virgo",
    name: "Virgo",
    mission: "Virgo",
    band: "gw",
    energyRange: "10–5000 Hz",
    type: "ground",
    subjectKeywords: ["virgo detection", "virgo/ligo", "ligo/virgo"],
    bodyKeywords: ["virgo detection", "virgo detector"],
    dataUrl: "https://gwosc.org/",
    whyNotNote: "Same constraints as LIGO: only short GRBs from BNS/NSBH mergers produce detectable gravitational waves.",
  },
  {
    id: "kagra",
    name: "KAGRA",
    mission: "KAGRA",
    band: "gw",
    energyRange: "10–5000 Hz",
    type: "ground",
    subjectKeywords: ["kagra"],
    bodyKeywords: ["kagra"],
    dataUrl: "https://gwosc.org/",
    whyNotNote: "Same constraints as LIGO/Virgo.",
  },
  // ── Neutrino ─────────────────────────────────────────────────────────────
  {
    id: "icecube",
    name: "IceCube",
    mission: "IceCube",
    band: "neutrino",
    energyRange: "1 TeV – 1 PeV",
    type: "ground",
    subjectKeywords: ["icecube", "ice cube", "icecube neutrino", "icecube detection"],
    bodyKeywords: ["icecube", "ice cube", "icecube neutrino"],
    dataUrl: "https://gcn.nasa.gov/missions/icecube",
    whyNotNote: "IceCube detects high-energy neutrinos. Most GRBs produce undetectable neutrino flux at Earth; only the nearest or brightest events are candidates.",
  },
  {
    id: "antares",
    name: "ANTARES",
    mission: "ANTARES",
    band: "neutrino",
    energyRange: "100 GeV – 1 PeV",
    type: "ground",
    subjectKeywords: ["antares", "antares neutrino", "antares detection"],
    bodyKeywords: ["antares", "antares neutrino"],
    whyNotNote: "ANTARES detects high-energy neutrinos from the Southern sky; GRB must be below the horizon at the Mediterranean site.",
  },
];

// ─── Types ────────────────────────────────────────────────────────────────────

export interface DetectionSource {
  type: "circular" | "catalog";
  circularId?: number;
  subject?: string;
  gcnUrl?: string | null;
  matchedKeyword?: string;
  catalogName?: string;
  catalogUrl?: string;
}

export interface SatelliteCoverageRow {
  id: string;
  name: string;
  mission: string;
  band: BandId;
  bandLabel: string;
  energyRange: string;
  type: "space" | "ground";
  status: "detected" | "upper-limit" | "not-observed" | "no-report";
  sources: DetectionSource[];
  whyNotNote: string;
  dataUrl?: string;
}

export interface BandSection {
  band: BandId;
  label: string;
  wavelengthRange: string;
  color: string;
  satellites: SatelliteCoverageRow[];
  detectedCount: number;
}

export interface SatelliteCoverageResult {
  eventId: string;
  bands: BandSection[];
  summary: {
    total: number;
    detected: number;
    upperLimit: number;
    notObserved: number;
    noReport: number;
  };
  circularsScanned: number;
  heasarcQueried: boolean;
}

// ─── Circular parsing ─────────────────────────────────────────────────────────

type CircularInput = {
  subject: string;
  body: string;
  circularId: number;
  gcnUrl: string | null;
};

/** Negative phrasing that turns a mention into a non-detection / upper limit. */
const NEGATION_RE =
  /not detected|upper limit|no detection|non.detection|no afterglow|not found|not visible|no source|no counterpart|no significant|did not detect|no credible/i;

/**
 * Decide detected vs. upper-limit for ONE keyword match.
 *
 * The negation test is scoped to a window around the matched keyword, not the
 * whole circular. A single circular routinely reports a detection by one
 * instrument and a non-detection by another ("Fermi GBM detected the burst;
 * no optical counterpart was found"); scanning the full text would wrongly
 * stamp the detecting instrument as an upper limit too. The window is wide
 * enough to catch the clause the keyword sits in without bleeding into the
 * next instrument's sentence.
 */
const NEGATION_WINDOW = 120;

function statusForMatch(text: string, keyword: string): "detected" | "upper-limit" {
  const at = text.indexOf(keyword.toLowerCase());
  if (at === -1) return "detected";
  const from = Math.max(0, at - NEGATION_WINDOW);
  const to = Math.min(text.length, at + keyword.length + NEGATION_WINDOW);
  return NEGATION_RE.test(text.slice(from, to)) ? "upper-limit" : "detected";
}

/**
 * Remove the event's own identifier from text before instrument matching.
 *
 * Some events are NAMED after the instrument that found them — a neutrino event
 * is "ICECUBE-260315A", so the word "IceCube" appears in the subject of EVERY
 * circular about it, including optical and gamma-ray follow-ups that merely cite
 * the event by name. Without this, IceCube is credited as the source of a
 * COLIBRÍ optical circular. Stripping the identifier leaves only genuine
 * instrument mentions ("IceCube observation of a neutrino candidate" still
 * matches; "IceCube-260315A: COLIBRÍ optical observations" no longer does).
 */
function stripIdentifier(text: string, identifierLower: string | null): string {
  if (!identifierLower) return text;
  return text.split(identifierLower).join(" ");
}

function extractCoverageFromCirculars(
  circulars: CircularInput[],
  eventIdentifier: string | null
): Map<string, { status: "detected" | "upper-limit"; sources: DetectionSource[] }> {
  const detections = new Map<string, { status: "detected" | "upper-limit"; sources: DetectionSource[] }>();
  const identifierLower = eventIdentifier ? eventIdentifier.toLowerCase() : null;

  for (const circular of circulars) {
    const subjectLower = stripIdentifier(circular.subject.toLowerCase(), identifierLower);
    const bodyLower = stripIdentifier(circular.body.toLowerCase(), identifierLower);
    const fullText = `${subjectLower} ${bodyLower}`;

    for (const satellite of SATELLITES) {
      // ATTRIBUTION IS FROM THE SUBJECT, NOT THE BODY.
      //
      // A GCN Circular's subject names the instrument that is reporting
      // ("GRB 260310A: AstroSat CZTI detection"); its body is full of
      // cross-references to OTHER instruments ("consistent with the Fermi GBM
      // trigger", "within the Konus-Wind error box"). Crediting a detection
      // from a body mention therefore manufactures false positives: scanning
      // bodies marked Fermi LAT as "detected" on GRB260310A citing a Fermi GBM
      // circular, when LAT never reported the burst at all. The subject is the
      // scientifically honest signal of who detected what.
      const subjectMatch = satellite.subjectKeywords.find((k) =>
        subjectLower.includes(k.toLowerCase())
      );

      if (!subjectMatch) continue;

      const matchedKeyword = subjectMatch;
      // detected vs. upper-limit: consult the subject AND the body, scoped to
      // the neighbourhood of this instrument's keyword so a non-detection
      // clause elsewhere in the circular does not demote a real detection.
      const status = statusForMatch(fullText, matchedKeyword);

      const source: DetectionSource = {
        type: "circular",
        circularId: circular.circularId,
        subject: circular.subject,
        gcnUrl: circular.gcnUrl,
        matchedKeyword,
      };

      const existing = detections.get(satellite.id);
      if (!existing) {
        detections.set(satellite.id, { status, sources: [source] });
      } else {
        // "detected" beats "upper-limit"; add source reference either way
        if (status === "detected" && existing.status === "upper-limit") {
          existing.status = "detected";
        }
        if (existing.sources.length < 5) existing.sources.push(source);
      }
    }
  }

  return detections;
}

// ─── HEASARC VO Cone Search ───────────────────────────────────────────────────
//
// Returns true if the catalog table has at least one entry within `sr` degrees
// of the given position. No API key required.
//
// VOTable response format (excerpt):
//   <TABLEDATA><TR><TD>...</TD></TR></TABLEDATA>
// Any <TR> inside <TABLEDATA> means a hit was found.

async function queryHeasarc(table: string, ra: number, dec: number, sr = 0.5): Promise<boolean> {
  const url = `https://heasarc.gsfc.nasa.gov/xamin/vo/cone?table=${table}&ra=${ra}&dec=${dec}&sr=${sr}`;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(3000),
      headers: { Accept: "application/xml, text/xml, */*" },
    });
    if (!res.ok) return false;
    const xml = await res.text();
    // Any TR in TABLEDATA = at least one catalog entry
    return /<TR[\s>]/i.test(xml);
  } catch {
    return false;
  }
}

// ─── Main build function ──────────────────────────────────────────────────────

export async function buildCoverageTable(
  event: {
    id: string | bigint;
    /** The event's own identifier (e.g. "ICECUBE-260315A"), stripped before
     *  instrument matching so an instrument name in the event name is not
     *  mistaken for a detection. */
    eventId?: string | null;
    ra: number | null;
    dec: number | null;
  },
  circulars: CircularInput[]
): Promise<SatelliteCoverageResult> {
  const circularDetections = extractCoverageFromCirculars(circulars, event.eventId ?? null);

  // Optional HEASARC catalog enrichment for Fermi GBM and Swift BAT.
  // Fire both queries in parallel; each has a 3-second timeout.
  let heasarcQueried = false;
  if (event.ra != null && event.dec != null) {
    heasarcQueried = true;
    const [fermiHit, swiftHit] = await Promise.all([
      queryHeasarc("fermigtrig", event.ra, event.dec),
      queryHeasarc("swiftgrb", event.ra, event.dec),
    ]);

    // Merge catalog hits: a catalog entry is a detection.
    // If GCN circulars already show a "detected" status, the catalog hit adds
    // a second source rather than duplicating the row.
    for (const { satId, hit, table, label } of [
      { satId: "fermi-gbm", hit: fermiHit, table: "fermigtrig", label: "HEASARC Fermi GBM Trigger Catalog" },
      { satId: "swift-bat", hit: swiftHit, table: "swiftgrb",   label: "HEASARC Swift BAT GRB Catalog"   },
    ]) {
      if (!hit) continue;
      const catalogSource: DetectionSource = {
        type: "catalog",
        catalogName: label,
        catalogUrl: `https://heasarc.gsfc.nasa.gov/db-perl/W3Browse/w3table.pl?tablehead=name%3D${table}`,
      };
      const existing = circularDetections.get(satId);
      if (!existing) {
        circularDetections.set(satId, { status: "detected", sources: [catalogSource] });
      } else {
        if (existing.sources.length < 5) existing.sources.push(catalogSource);
      }
    }
  }

  // Build per-band sections
  const bandMap = new Map(BANDS.map((b) => [b.id, b]));
  const sections: BandSection[] = BANDS.map((band) => {
    const sats = SATELLITES.filter((s) => s.band === band.id);
    const rows: SatelliteCoverageRow[] = sats.map((sat) => {
      const hit = circularDetections.get(sat.id);
      const bandDef = bandMap.get(sat.band)!;
      return {
        id: sat.id,
        name: sat.name,
        mission: sat.mission,
        band: sat.band,
        bandLabel: bandDef.label,
        energyRange: sat.energyRange,
        type: sat.type,
        status: hit ? hit.status : "no-report",
        sources: hit ? hit.sources : [],
        whyNotNote: sat.whyNotNote,
        dataUrl: sat.dataUrl,
      };
    });

    return {
      band: band.id,
      label: band.label,
      wavelengthRange: band.wavelengthRange,
      color: band.color,
      satellites: rows,
      detectedCount: rows.filter((r) => r.status === "detected").length,
    };
  });

  const allRows = sections.flatMap((s) => s.satellites);
  const summary = {
    total: allRows.length,
    detected: allRows.filter((r) => r.status === "detected").length,
    upperLimit: allRows.filter((r) => r.status === "upper-limit").length,
    notObserved: allRows.filter((r) => r.status === "not-observed").length,
    noReport: allRows.filter((r) => r.status === "no-report").length,
  };

  return {
    eventId: String(event.id),
    bands: sections,
    summary,
    circularsScanned: circulars.length,
    heasarcQueried,
  };
}
