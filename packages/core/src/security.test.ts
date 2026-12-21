import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { EDLPatchSchema } from "@lexic/schema";
import { LexicStore } from "./store.js";
import {
  assertAllowedExtension,
  assertPublicHttpsUrl,
  assertSafeId,
  assertWithinSize,
  escapeContentDispositionFilename,
  resolvePathWithin,
  safeExternalHttpsUrl,
  sanitizeFilename,
} from "./security.js";

describe("@lexic/core security", () => {
  it("blocks path traversal and unsafe identifiers", () => {
    assert.equal(assertSafeId("job_abc123"), "job_abc123");
    assert.throws(() => assertSafeId("../etc/passwd"));
    assert.throws(() => assertSafeId("job/123"));
    assert.throws(() => assertSafeId("job\\123"));
    assert.throws(() => assertSafeId("job\0bad"));
    assert.throws(() => assertSafeId(""));
  });

  it("prevents escaping root directory with resolvePathWithin", () => {
    const inside = resolvePathWithin("/tmp/lexic-root", "jobs", "job_1");
    assert.equal(inside, "/tmp/lexic-root/jobs/job_1");
    assert.throws(() => resolvePathWithin("/tmp/lexic-root", "..", "secret.txt"));
    assert.throws(() => resolvePathWithin("/tmp/lexic-root", "/etc/passwd"));
  });

  it("sanitizes filenames and blocks dangerous upload extensions", () => {
    assert.equal(sanitizeFilename("../../evil video?.mp4"), "evil_video_.mp4");
    assert.equal(escapeContentDispositionFilename('a"b\r\nc.mp4'), "a_b__c.mp4");
    assert.equal(assertAllowedExtension("clip.MP4", "video"), ".mp4");
    assert.throws(() => assertAllowedExtension("shell.sh", "video"));
    assert.throws(() => assertAllowedExtension("xss.svg", "video"));
    assert.equal(assertAllowedExtension("voice.webm", "audio"), ".webm");
    assert.throws(() => assertAllowedExtension("payload.exe", "audio"));
  });

  it("enforces non-empty and max upload size caps", () => {
    assert.doesNotThrow(() => assertWithinSize(1024, 2048, "video"));
    assert.throws(() => assertWithinSize(0, 2048, "video"));
    assert.throws(() => assertWithinSize(4096, 2048, "video"));
  });

  it("blocks SSRF targets (HTTP, localhost, loopback, link-local, RFC1918)", () => {
    assert.ok(assertPublicHttpsUrl("https://cdn.example.com/reel.mp4"));
    assert.throws(() => assertPublicHttpsUrl("http://cdn.example.com/reel.mp4"));
    assert.throws(() => assertPublicHttpsUrl("https://localhost/reel.mp4"));
    assert.throws(() => assertPublicHttpsUrl("https://127.0.0.1/reel.mp4"));
    assert.throws(() => assertPublicHttpsUrl("https://169.254.169.254/latest/meta-data"));
    assert.throws(() => assertPublicHttpsUrl("https://10.0.0.5/internal.mp4"));
    assert.throws(() => assertPublicHttpsUrl("https://192.168.1.10/video.mp4"));
    assert.throws(() => assertPublicHttpsUrl("https://172.16.0.9/video.mp4"));
    assert.throws(() => assertPublicHttpsUrl("https://[::1]/video.mp4"));
  });

  it("filters unsafe external permalink URLs (blocks javascript: and http:)", () => {
    assert.equal(safeExternalHttpsUrl("javascript:alert(1)"), undefined);
    assert.equal(safeExternalHttpsUrl("http://instagram.com/reel/1"), undefined);
    assert.equal(
      safeExternalHttpsUrl("https://www.instagram.com/reel/abc/"),
      "https://www.instagram.com/reel/abc/",
    );
  });

  it("rejects malformed CSS color injection in EDLPatchSchema", () => {
    assert.doesNotThrow(() =>
      EDLPatchSchema.parse({
        summary: "Valid color update",
        captions: { activeColor: "#FFD60A", pillBg: "rgba(17, 20, 34, 0.72)" },
      }),
    );
    assert.throws(() =>
      EDLPatchSchema.parse({
        summary: "CSS injection attempt",
        captions: { activeColor: "red; background:url(https://evil.test)" },
      }),
    );
  });

  it("deletes recent job and upload dirs safely and rejects traversal ids", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "lexic-del-"));
    try {
      const store = new LexicStore(tmpDir);
      const jobDir = store.jobDir("job_safe1");
      const uploadDir = path.join(tmpDir, "uploads", "job_safe1");
      await fs.mkdir(jobDir, { recursive: true });
      await fs.mkdir(uploadDir, { recursive: true });
      await fs.writeFile(path.join(jobDir, "job.json"), "{}");
      await fs.writeFile(path.join(uploadDir, "video.mp4"), "data");

      await assert.rejects(() => store.deleteJob("../outside"));
      await store.deleteJob("job_safe1");
      await assert.rejects(() => fs.stat(jobDir));
      await assert.rejects(() => fs.stat(uploadDir));
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
