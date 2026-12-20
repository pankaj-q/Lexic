import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { getPreset } from "@lexic/schema";
import {
  applyEDLPatch,
  clampZoomEvents,
  deduplicateRanges,
  snapRangeToWords,
} from "./guardrails.js";
import { Lexic } from "./pipeline.js";

describe("@lexic/core guardrails", () => {
  it("snaps cut ranges to word boundaries with safe padding", () => {
    const words = [
      { text: "Hello", startMs: 1000, endMs: 1400 },
      { text: "world", startMs: 1500, endMs: 2100 },
      { text: "today", startMs: 2200, endMs: 2700 },
    ];
    const snapped = snapRangeToWords(1200, 2300, words, 5000, 80, 120);
    assert.equal(snapped.startMs, 920);
    assert.equal(snapped.endMs, 2820);
  });

  it("limits zoom events by cooldown and max scale", () => {
    const clamped = clampZoomEvents(
      [
        { id: "1", startMs: 1000, endMs: 3000, scale: 1.9, easing: "spring", reason: "hook" },
        { id: "2", startMs: 3200, endMs: 5000, scale: 1.2, easing: "spring", reason: "too_close" },
        { id: "3", startMs: 8000, endMs: 10500, scale: 1.15, easing: "ease-in-out", reason: "push" },
      ],
      30000,
      { maxScale: 1.25, minCooldownMs: 3500, maxEventsPerMin: 6 },
    );
    assert.equal(clamped.length, 2);
    assert.equal(clamped[0]?.scale, 1.25);
  });

  it("deduplicates overlapping candidate ranges", () => {
    const out = deduplicateRanges([
      { startMs: 0, endMs: 30000 },
      { startMs: 5000, endMs: 32000 },
      { startMs: 40000, endMs: 75000 },
    ]);
    assert.equal(out.length, 2);
  });

  it("applies EDLPatch cleanly without mutating original clip", () => {
    const orig = {
      clipId: "clip_01",
      jobId: "job_1",
      status: "needs_review" as const,
      title: "Original",
      hookReason: "Test",
      language: "en" as const,
      scores: { hook: 8, clarity: 8, retention: 8, intentMatch: 8 },
      blueprint: getPreset("bold-viral"),
      durationMs: 30000,
      sourceVideoPath: "/tmp/a.mp4",
      segments: [{ id: "s1", sourceStartMs: 5000, sourceEndMs: 35000, reason: "hook" }],
      zoomEvents: [{ id: "z1", startMs: 1000, endMs: 3500, scale: 1.18, easing: "spring" as const, reason: "hook" }],
      captionWords: [{ text: "Test", startMs: 100, endMs: 400, emphasis: false }],
      progressBar: true,
      commandHistory: [],
      version: 1,
    };

    const next = applyEDLPatch(
      orig,
      {
        summary: "Yellow captions, remove zoom, warm look",
        captions: { activeColor: "#FFD60A", fontSizePx: 80 },
        zoom: { mode: "remove_all" },
        color: { preset: "warm-podcast", warmth: 0.14 },
      },
      "make yellow, remove zoom, warm look",
      [],
      60000,
    );

    assert.equal(orig.zoomEvents.length, 1);
    assert.equal(next.zoomEvents.length, 0);
    assert.equal(next.blueprint.captions.fontSizePx, 80);
    assert.equal(next.blueprint.color.preset, "warm-podcast");
    assert.equal(next.version, 2);
  });
});

describe("@lexic/core store & command undo", () => {
  it("supports command application and undo snapshot restoration", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "lexic-test-"));
    try {
      const lexic = new Lexic({
        dataDir: tmpDir,
        llm: { provider: "mock" },
        asr: {
          provider: "mock",
          mlxWorkerUrl: "http://localhost:8000",
          whisperCppBin: "whisper-cli",
        },
      });

      const preset = getPreset("clean-studio");
      await lexic.store.saveJob({
        id: "j1",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        stage: "ready",
        progress: 100,
        message: "Ready",
        sourceFileName: "sample.mp4",
        sourceVideoPath: "/tmp/sample.mp4",
        sourceDurationMs: 45000,
        prompt: "find hooks",
        presetId: "clean-studio",
        language: "hinglish",
        clipCountTarget: 1,
        clips: [
          {
            clipId: "clip_01",
            jobId: "j1",
            status: "needs_review",
            title: "Demo",
            hookReason: "Hook",
            language: "hinglish",
            scores: { hook: 8, clarity: 8, retention: 8, intentMatch: 8 },
            blueprint: preset,
            durationMs: 30000,
            sourceVideoPath: "/tmp/sample.mp4",
            segments: [{ id: "s1", sourceStartMs: 0, sourceEndMs: 30000, reason: "hook" }],
            zoomEvents: [{ id: "z1", startMs: 1000, endMs: 3500, scale: 1.12, easing: "spring", reason: "hook" }],
            captionWords: [{ text: "Dekho", startMs: 0, endMs: 300, emphasis: false }],
            progressBar: true,
            commandHistory: [],
            version: 1,
          },
        ],
      });

      const { clip: patched } = await lexic.applyCommand("j1", "clip_01", "remove zoom and make captions yellow");
      assert.equal(patched.zoomEvents.length, 0);
      assert.equal(patched.blueprint.captions.colors.active, "#FFD60A");

      const { clip: restored } = await lexic.undoClip("j1", "clip_01");
      assert.equal(restored.zoomEvents.length, 1);
      assert.equal(restored.blueprint.captions.colors.active, "#7C6BF6");
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
