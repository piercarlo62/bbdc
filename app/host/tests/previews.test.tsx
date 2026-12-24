import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { FileCard } from "../src/components/FileCard";
import { PreviewPanel } from "../src/components/PreviewPanel";
import type { Deliverable, PreviewArtifact } from "../src/types";

const file: Deliverable = {
  path: "deck.html",
  abs: "C:/ws/deck.html",
  name: "deck.html",
  kind: "html",
  status: "created",
  size: 24,
  lines: 1,
  added: 1,
  removed: 0,
};

const artifact: PreviewArtifact = {
  id: "file:C:/ws/deck.html",
  kind: "website",
  title: "deck.html",
  content: "<h1>Hi</h1>",
};

describe("file previews", () => {
  it("renders a file card with its type, name and diff", () => {
    const html = renderToString(<FileCard file={file} workspace="C:/ws" onPreview={() => {}} onAttach={() => {}} />);
    expect(html).toContain("deck.html");
    expect(html).toContain("HTML");
    expect(html).toContain("1 lines added");
    expect(html).toContain("Preview");
  });

  it("renders a preview panel with the live preview subbar", () => {
    const html = renderToString(
      <PreviewPanel items={[artifact]} selected={artifact.id} onSelect={() => {}} onCloseTab={() => {}} />,
    );
    expect(html).toContain("deck.html");
    expect(html).toContain("Live preview");
    expect(html).toContain("Code");
  });

  it("renders a table preview from csv text", () => {
    const csv: PreviewArtifact = { id: "t", kind: "table", title: "plan.csv", content: "a,b\n1,2" };
    const html = renderToString(<PreviewPanel items={[csv]} selected={csv.id} onSelect={() => {}} onCloseTab={() => {}} />);
    expect(html).toContain("Spreadsheet view");
    expect(html).toContain("1,2".split(",")[0]);
  });
});
