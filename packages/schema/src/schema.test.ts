import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ClipEDLSchema,
  EDLPatchSchema,
  PRESET_LIST,
  getPreset,
} from "./index.js";

describe("@lexic/schema", () => {
  it("exposes exactly 3 starter presets for Phase 1", () => {
    assert.equal(PRESET_LIST.length, 3);
    assert.deepEqual(
      PRESET_LIST.map((p) => p.id),
      ["bold-viral", "clean-studio", "warm-podcast"],
    );
  });

  it("clones preset safely without mutating global constant", () => {
    const a = getPreset("bold-viral");
    a.captions.fontSizePx = 99;
    const b = getPreset("bold-viral");
    assert.equal(b.captions.fontSizePx, 72);
  });

  it("validates a complete ClipEDL", () => {
    const parsed = ClipEDLSchema.parse({
      clipId: "clip_1",
      jobId: "job_1",
      title: "Strong hook title",
      hookReason: "Contrarian opening line",
      language: "hinglish",
      scores: { hook: 9.1, clarity: 8.8, retention: 8.9, intentMatch: 9.2 },
      blueprint: getPreset("warm-podcast"),
      durationMs: 38000,
      sourceVideoPath: "/tmp/input.mp4",
      segments: [{ id: "s1", sourceStartMs: 12000, sourceEndMs: 50000 }],
      zoomEvents: [{ id: "z1", startMs: 1000, endMs: 4000, scale: 1.12 }],
      captionWords: [{ text: "Dekho", startMs: 0, endMs: 350, emphasis: true }],
    });
    assert.equal(parsed.status, "needs_review");
    assert.equal(parsed.language, "hinglish");
  });

  it("rejects unsafe zoom scale above 1.35 in EDLPatch", () => {
    assert.throws(() =>
      EDLPatchSchema.parse({
        summary: "extreme zoom",
        zoom: { punchInScale: 2.5 },
      }),
    );
  });
});
