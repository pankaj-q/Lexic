import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { ClipEDL, JobRecord, StyleBlueprint, TranscriptResult } from "@lexic/schema";
import { assertSafeId, resolvePathWithin } from "./security.js";

export class LexicStore {
  constructor(readonly dataDir: string) {}

  jobDir(jobId: string): string {
    return resolvePathWithin(this.dataDir, "jobs", assertSafeId(jobId, "jobId"));
  }

  jobJsonPath(jobId: string): string {
    return resolvePathWithin(this.jobDir(jobId), "job.json");
  }

  transcriptPath(jobId: string): string {
    return resolvePathWithin(this.jobDir(jobId), "transcript.json");
  }

  historyPath(jobId: string, clipId: string): string {
    return resolvePathWithin(
      this.jobDir(jobId),
      "history",
      `${assertSafeId(clipId, "clipId")}.json`,
    );
  }

  stylesDir(): string {
    return resolvePathWithin(this.dataDir, "styles");
  }

  styleJsonPath(styleId: string): string {
    return resolvePathWithin(
      this.stylesDir(),
      `${assertSafeId(styleId, "styleId")}.json`,
    );
  }

  async saveStyle(style: StyleBlueprint): Promise<StyleBlueprint> {
    await this.writeJsonAtomic(this.styleJsonPath(style.id), style);
    return style;
  }

  async getStyle(styleId: string): Promise<StyleBlueprint | null> {
    try {
      const text = await fs.readFile(this.styleJsonPath(styleId), "utf8");
      return JSON.parse(text) as StyleBlueprint;
    } catch {
      return null;
    }
  }

  async listStyles(): Promise<StyleBlueprint[]> {
    try {
      const entries = await fs.readdir(this.stylesDir());
      const out: StyleBlueprint[] = [];
      for (const f of entries) {
        if (!f.endsWith(".json")) continue;
        const raw = await fs.readFile(resolvePathWithin(this.stylesDir(), f), "utf8");
        out.push(JSON.parse(raw) as StyleBlueprint);
      }
      return out.sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return [];
    }
  }

  async deleteStyle(styleId: string): Promise<void> {
    await fs.rm(this.styleJsonPath(styleId), { force: true });
  }

  private async writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
    await fs.rename(tmp, filePath);
  }

  async saveJob(job: JobRecord): Promise<JobRecord> {
    const updated: JobRecord = { ...job, updatedAt: new Date().toISOString() };
    await this.writeJsonAtomic(this.jobJsonPath(job.id), updated);
    return updated;
  }

  async getJob(jobId: string): Promise<JobRecord | null> {
    try {
      const text = await fs.readFile(this.jobJsonPath(jobId), "utf8");
      return JSON.parse(text) as JobRecord;
    } catch {
      return null;
    }
  }

  async listJobs(): Promise<JobRecord[]> {
    const jobsRoot = resolvePathWithin(this.dataDir, "jobs");
    try {
      const entries = await fs.readdir(jobsRoot, { withFileTypes: true });
      const jobs: JobRecord[] = [];
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        const job = await this.getJob(e.name);
        if (job) jobs.push(job);
      }
      return jobs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch {
      return [];
    }
  }

  async deleteJob(jobId: string): Promise<void> {
    const safeId = assertSafeId(jobId, "jobId");
    const jobPath = resolvePathWithin(this.dataDir, "jobs", safeId);
    const uploadsPath = resolvePathWithin(this.dataDir, "uploads", safeId);
    await Promise.all([
      fs.rm(jobPath, { recursive: true, force: true }),
      fs.rm(uploadsPath, { recursive: true, force: true }),
    ]);
  }

  async saveTranscript(jobId: string, transcript: TranscriptResult): Promise<void> {
    await this.writeJsonAtomic(this.transcriptPath(jobId), transcript);
  }

  async getTranscript(jobId: string): Promise<TranscriptResult | null> {
    try {
      const text = await fs.readFile(this.transcriptPath(jobId), "utf8");
      return JSON.parse(text) as TranscriptResult;
    } catch {
      return null;
    }
  }

  async pushClipSnapshot(jobId: string, clip: ClipEDL): Promise<void> {
    const existing = await this.getClipSnapshots(jobId, clip.clipId);
    const trimmed = [...existing.slice(-14), structuredClone(clip)];
    await this.writeJsonAtomic(this.historyPath(jobId, clip.clipId), trimmed);
  }

  async popClipSnapshot(jobId: string, clipId: string): Promise<ClipEDL | null> {
    const existing = await this.getClipSnapshots(jobId, clipId);
    if (existing.length === 0) return null;
    const prev = existing.pop() ?? null;
    await this.writeJsonAtomic(this.historyPath(jobId, clipId), existing);
    return prev;
  }

  async getClipSnapshots(jobId: string, clipId: string): Promise<ClipEDL[]> {
    try {
      const text = await fs.readFile(this.historyPath(jobId, clipId), "utf8");
      return JSON.parse(text) as ClipEDL[];
    } catch {
      return [];
    }
  }
}
