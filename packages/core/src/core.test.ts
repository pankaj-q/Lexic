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
import { smoothReframeTrack } from "./reframe.js";
import { buildBlueprintFromSignals } from "./reference.js";
import {
  InstagramReelsPublisher,
  buildInstagramCaption,
  getInstagramStatus,
} from "./publishers/instagram.js";
import { planSfxEvents } from "./sfx.js";
import { tightenClipTiming } from "./silence.js";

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
      reframeTrack: [],
      zoomEvents: [{ id: "z1", startMs: 1000, endMs: 3500, scale: 1.18, easing: "spring" as const, reason: "hook" }],
      sfxEvents: [],
      visualCues: [],
      captionWords: [{ text: "Test", startMs: 100, endMs: 400, emphasis: false }],
      silenceTightened: false,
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
            reframeTrack: [],
            zoomEvents: [{ id: "z1", startMs: 1000, endMs: 3500, scale: 1.12, easing: "spring", reason: "hook" }],
            sfxEvents: [],
            visualCues: [],
            captionWords: [{ text: "Dekho", startMs: 0, endMs: 300, emphasis: false }],
            silenceTightened: false,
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

describe("@lexic/core phase 2 features", () => {
  it("tightens long silences and drops isolated filler words", () => {
    const result = tightenClipTiming({
      sourceStartMs: 10000,
      sourceEndMs: 18000,
      words: [
        { text: "Start", startMs: 200, endMs: 600, emphasis: false },
        { text: "um", startMs: 700, endMs: 900, emphasis: false },
        { text: "here", startMs: 950, endMs: 1300, emphasis: false },
        { text: "payoff", startMs: 4200, endMs: 4700, emphasis: true },
        { text: "line", startMs: 4800, endMs: 5200, emphasis: false },
      ],
      maxGapMs: 500,
    });
    assert.equal(result.segments.length, 2);
    assert.ok(result.removedMs > 2000);
    assert.equal(result.captionWords.some((w) => w.text === "um"), false);
  });

  it("smooths noisy reframe jitter with deadzone hysteresis", () => {
    const smoothed = smoothReframeTrack(
      [
        { timelineMs: 0, cx: 0.5, cy: 0.35 },
        { timelineMs: 250, cx: 0.51, cy: 0.36 },
        { timelineMs: 500, cx: 0.52, cy: 0.35 },
        { timelineMs: 1000, cx: 0.72, cy: 0.34 },
      ],
      0.5,
      0.08,
    );
    assert.equal(smoothed.length, 2);
    assert.ok(smoothed[1]!.cx > 0.55 && smoothed[1]!.cx < 0.72);
  });

  it("plans subtle zoom-in + clicky zoom-out SFX events matching blueprint toggle", () => {
    const bp = getPreset("bold-viral");
    const sfx = planSfxEvents(
      [
        { id: "z1", startMs: 1200, endMs: 3800, scale: 1.18, easing: "snap-punch", reason: "hook" },
        { id: "z2", startMs: 9000, endMs: 12000, scale: 1.1, easing: "ease-in-out", reason: "push" },
      ],
      bp,
    );
    assert.equal(sfx.length, 4);
    assert.equal(sfx[0]?.type, "impact_soft");
    assert.ok(["click", "tick", "shutter"].includes(sfx[1]!.type));

    bp.audio.enableSfx = false;
    assert.equal(planSfxEvents([], bp).length, 0);
  });

  it("plans distinct subtle word-level SFX with cooldowns and soft volume", () => {
    const bp = getPreset("bold-viral");
    const words = [
      { text: "$100", startMs: 1000, endMs: 1400, emphasis: true },
      { text: "billion", startMs: 1500, endMs: 1900, emphasis: true }, // inside cooldown -> skipped
      { text: "mistake", startMs: 3200, endMs: 3600, emphasis: true },
      { text: "90%", startMs: 5600, endMs: 6000, emphasis: false }, // auto-detected stat!
      { text: "wins!", startMs: 8000, endMs: 8500, emphasis: true },
    ];
    const events = planSfxEvents([], bp, words);
    assert.equal(events.length, 4);
    assert.ok(["coin_ding", "cash_chime", "sparkle"].includes(events[0]!.type));
    assert.ok(["snap", "impact_soft", "thud_soft"].includes(events[1]!.type));
    assert.ok(["counter_tick", "chart_pop", "tick"].includes(events[2]!.type));
    assert.ok(["bell_soft", "chime", "glass_shimmer"].includes(events[3]!.type));
    for (const ev of events) {
      assert.ok(ev.gainDb <= -17, `expected soft gain <= -17 dB, got ${ev.gainDb}`);
    }

    bp.audio.enableWordSfx = false;
    assert.equal(planSfxEvents([], bp, words).length, 0);
  });
});

describe("@lexic/core phase 3 reference style cloning", () => {
  it("converts high-energy warm reference signals into a valid StyleBlueprint", () => {
    const bp = buildBlueprintFromSignals({
      refPath: "/tmp/ref_viral.mp4",
      signals: {
        durationMs: 32000,
        width: 1080,
        height: 1920,
        fps: 30,
        cutsPerMin: 20,
        avgBrightness: 0.56,
        avgSaturation: 0.65,
        avgContrast: 0.72,
        warmth: 0.12,
        motionEnergy: 0.7,
      },
    });
    assert.equal(bp.source.type, "reference_video");
    assert.ok(bp.camera.zoomsPerMin >= 1.5 && bp.camera.zoomsPerMin <= 4);
    assert.equal(bp.color.preset, "warm-podcast");
    assert.equal(bp.audio.enableSfx, true);
  });

  it("persists and lists saved custom styles in LexicStore", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "lexic-styles-"));
    try {
      const lexic = new Lexic({ dataDir: tmpDir, llm: { provider: "mock" } });
      const style = buildBlueprintFromSignals({
        refPath: "/tmp/ref_clean.mp4",
        name: "My Podcast Vibe",
        signals: {
          durationMs: 40000,
          width: 1080,
          height: 1920,
          fps: 30,
          cutsPerMin: 6,
          avgBrightness: 0.5,
          avgSaturation: 0.35,
          avgContrast: 0.42,
          warmth: -0.06,
          motionEnergy: 0.25,
        },
      });
      await lexic.store.saveStyle(style);
      const list = await lexic.store.listStyles();
      assert.equal(list.length, 1);
      assert.equal(list[0]?.name, "My Podcast Vibe");
      assert.equal(list[0]?.color.preset, "cool-studio");
      await lexic.store.deleteStyle(style.id);
      assert.equal((await lexic.store.listStyles()).length, 0);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("@lexic/core phase 4 instagram reels publisher", () => {
  const sampleClip = {
    clipId: "clip_01",
    jobId: "job_1",
    status: "approved" as const,
    title: "Founder Mistake #1",
    hookReason: "Stop burying your best insight.",
    language: "hinglish" as const,
    scores: { hook: 9.2, clarity: 9.0, retention: 8.8, intentMatch: 9.1 },
    blueprint: getPreset("bold-viral"),
    durationMs: 38000,
    sourceVideoPath: "/tmp/in.mp4",
    segments: [{ id: "s1", sourceStartMs: 0, sourceEndMs: 38000, reason: "hook" }],
    reframeTrack: [],
    zoomEvents: [],
    sfxEvents: [],
    visualCues: [],
    captionWords: [],
    silenceTightened: false,
    progressBar: true,
    commandHistory: [],
    version: 1,
  };

  it("reports missing env cleanly when unconfigured", () => {
    const status = getInstagramStatus({ apiVersion: "v22.0" });
    assert.equal(status.configured, false);
    assert.deepEqual(status.missingEnv, ["INSTAGRAM_USER_ID", "INSTAGRAM_ACCESS_TOKEN"]);
  });

  it("builds a clean Hinglish caption with hashtags", () => {
    const caption = buildInstagramCaption(sampleClip);
    assert.ok(caption.includes("Founder Mistake #1"));
    assert.ok(caption.includes("#hinglish"));
  });

  it("rejects non-HTTPS localhost video URLs before calling Meta", async () => {
    const pub = new InstagramReelsPublisher({
      config: { userId: "123", accessToken: "tok", apiVersion: "v22.0" },
      pollIntervalMs: 0,
    });
    await assert.rejects(
      () => pub.publishClip({ clip: sampleClip, videoUrl: "http://localhost:3000/v.mp4" }),
      /HTTPS|localhost/i,
    );
  });

  it("executes create -> poll -> publish -> permalink flow using Bearer header", async () => {
    const calls: string[] = [];
    const authHeaders: Array<string | null> = [];
    let polls = 0;
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(url);
      const headers = new Headers(init?.headers);
      authHeaders.push(headers.get("authorization"));
      assert.equal(url.includes("access_token="), false);
      if (url.endsWith("/123/media")) {
        return new Response(JSON.stringify({ id: "cont_9" }), { status: 200 });
      }
      if (url.includes("/cont_9?fields=status_code")) {
        polls += 1;
        return new Response(
          JSON.stringify({ status_code: polls < 2 ? "IN_PROGRESS" : "FINISHED" }),
          { status: 200 },
        );
      }
      if (url.endsWith("/123/media_publish")) {
        return new Response(JSON.stringify({ id: "media_42" }), { status: 200 });
      }
      if (url.includes("/media_42?fields=permalink")) {
        return new Response(
          JSON.stringify({ permalink: "https://instagram.com/reel/abc/" }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    };

    const pub = new InstagramReelsPublisher({
      config: { userId: "123", accessToken: "tok", apiVersion: "v22.0" },
      fetchImpl: mockFetch,
      pollIntervalMs: 0,
      maxPollAttempts: 5,
    });

    const result = await pub.publishClip({
      clip: sampleClip,
      videoUrl: "https://cdn.example.com/reel.mp4",
    });

    assert.equal(result.published, true);
    assert.equal(result.externalId, "media_42");
    assert.equal(result.permalink, "https://instagram.com/reel/abc/");
    assert.equal(polls, 2);
    assert.equal(calls.length, 5);
    assert.ok(authHeaders.every((h) => h === "Bearer tok"));
  });
});
