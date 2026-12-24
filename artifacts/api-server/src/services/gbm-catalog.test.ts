import { afterEach, describe, it, expect, vi } from "vitest";

import { buildBurst, lightCurvesFor, lookupGbmBurst, nearestRow, parseTapText, toMjd } from "./gbm-catalog";

// Rows as HEASARC returned them on 2026-12-24.
const BURST = `trigger_name|trigger_time   |t90    |t90_error|t90_start
bn150514774 |57156.774367501|10.8132|  1.07196|0.00296599

Number of rows:    1
Number of columns: 5
`;
const EMPTY = `trigger_name|trigger_time|t90

Number of rows:    0
Number of columns: 3
`;
const ERROR = `<?xml version="1.0"?><INFO name="QUERY_STATUS" value="ERROR">Unsupported format | csv</INFO>`;

const TRIGGER_TIME = new Date("2015-05-14T18:35:05.350Z");

afterEach(() => vi.unstubAllGlobals());

describe("parseTapText", () => {
  it("reads rows and an empty result", () => {
    expect(parseTapText(BURST)[0]!["t90"]).toBe("10.8132");
    expect(parseTapText(EMPTY)).toEqual([]);
  });

  it("throws on an error page rather than reading it as no match", () => {
    expect(() => parseTapText(ERROR)).toThrow();
  });
});

describe("nearestRow", () => {
  const rows = parseTapText(BURST);

  it("matches GRB150514A by its published trigger time", () => {
    expect(nearestRow(rows, toMjd(TRIGGER_TIME))?.["trigger_name"]).toBe("bn150514774");
  });

  it("does not match a burst a minute away", () => {
    expect(nearestRow(rows, toMjd(new Date(TRIGGER_TIME.getTime() + 60_000)))).toBeNull();
  });
});

describe("buildBurst", () => {
  it("leaves T90 null for a trigger that has none yet", () => {
    const b = buildBurst(null, { trigger_name: "bn261223421", trigger_time: "61397.420774639" });
    expect(b?.t90).toBeNull();
    expect(b?.lightCurves).toHaveLength(4);
  });

  it("treats a blank or non-positive T90 as missing, start included", () => {
    for (const t90 of ["", "0", "-1"]) {
      const b = buildBurst({ trigger_name: "bn261223421", t90, t90_start: "0" }, null);
      expect(b?.t90).toBeNull();
      expect(b?.t90Start).toBeNull();
    }
  });

  it("is null when neither table has the burst", () => {
    expect(buildBurst(null, null)).toBeNull();
  });
});

describe("lightCurvesFor", () => {
  it("builds the HEASARC path from the trigger name", () => {
    expect(lightCurvesFor("bn261223099")[0]!.url).toBe(
      "https://heasarc.gsfc.nasa.gov/FTP/fermi/data/gbm/triggers/2026/bn261223099/quicklook/glg_lc_medres34_bn261223099.gif",
    );
  });

  it("builds nothing from a name it does not recognise", () => {
    expect(lightCurvesFor("../../etc")).toEqual([]);
  });
});

describe("lookupGbmBurst", () => {
  it("throws when HEASARC fails, and does not cache the failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    await expect(lookupGbmBurst(TRIGGER_TIME)).rejects.toThrow("503");

    const ok = vi.fn(async () => new Response(BURST));
    vi.stubGlobal("fetch", ok);
    expect((await lookupGbmBurst(TRIGGER_TIME))?.t90).toBe(10.8132);
    await lookupGbmBurst(TRIGGER_TIME);
    expect(ok).toHaveBeenCalledTimes(2); // one per table, then served from cache
  });
});
