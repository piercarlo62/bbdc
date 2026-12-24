import readline from "node:readline";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function reply(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const text = line.trim();
  if (!text) return;
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    return;
  }
  if (msg.method === "initialize") {
    return reply(msg.id, {
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "fixture", version: "1.0.0" },
    });
  }
  if (msg.method === "tools/list") {
    return reply(msg.id, {
      tools: [
        {
          name: "echo",
          description: "Echo the text",
          inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
        },
        {
          name: "image",
          description: "Return a PNG",
          inputSchema: { type: "object", properties: {} },
        },
        {
          name: "boom",
          description: "Return an error",
          inputSchema: { type: "object", properties: {} },
          annotations: { readOnlyHint: true },
        },
      ],
    });
  }
  if (msg.method === "tools/call") {
    const name = msg.params?.name;
    if (name === "echo") {
      return reply(msg.id, { content: [{ type: "text", text: String(msg.params?.arguments?.text ?? "") }] });
    }
    if (name === "image") {
      return reply(msg.id, { content: [{ type: "image", data: PNG, mimeType: "image/png" }] });
    }
    return reply(msg.id, { content: [{ type: "text", text: "unknown tool" }], isError: true });
  }
  if (msg.id != null) return reply(msg.id, {});
});
