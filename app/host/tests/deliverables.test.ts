import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { WorkspaceTracker } from "../server/agent/deliverables.js";

describe("workspace deliverables", () => {
  it("reports files the model writes inside the attachments folder", () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-deliv-"));
    const attachments = path.join(workspace, "attachments");
    fs.mkdirSync(attachments, { recursive: true });
    // A user attachment copied in before the turn starts is not a deliverable.
    fs.writeFileSync(path.join(attachments, "cv.pdf"), "user file");

    const tracker = new WorkspaceTracker(workspace);
    tracker.snapshot();

    fs.writeFileSync(path.join(attachments, "Piercarlo-Schiavo-CV-updated.html"), "<html>updated</html>", "utf8");
    const created = tracker.check("attachments/Piercarlo-Schiavo-CV-updated.html");
    expect(created?.status).toBe("created");
    expect(created?.kind).toBe("html");

    const untouched = tracker.check("attachments/cv.pdf");
    expect(untouched).toBeNull();
  });

  it("sweeps a PDF a script wrote during the turn", () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-sweep-"));
    const attachments = path.join(workspace, "attachments");
    fs.mkdirSync(attachments, { recursive: true });
    const tracker = new WorkspaceTracker(workspace);
    tracker.snapshot();
    fs.writeFileSync(path.join(attachments, "out.pdf"), "%PDF-1.4\n");
    const swept = tracker.sweep();
    expect(swept.map((file) => file.name)).toContain("out.pdf");
    expect(swept.find((file) => file.name === "out.pdf")?.kind).toBe("pdf");
  });
});
