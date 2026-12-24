import { cap, runProcess } from "./process.js";
import type { Tool } from "./registry.js";
import { defaultShell } from "./shell.js";
import type { CustomToolConfig } from "../../types.js";

/**
 * An instruction tool hands the model a fixed block of text the user wrote
 * (a checklist, a style rule, a standing instruction). It takes no arguments.
 */
export function instructionTool(config: CustomToolConfig): Tool {
  return {
    name: config.name,
    description: config.description || `Instruction: ${config.name}`,
    parameters: { type: "object", properties: {} },
    readOnlyHint: true,
    group: "custom",
    classify: () => ({ readOnly: true, reason: "instruction tool" }),
    async run() {
      return { ok: true, content: config.description || "(empty instruction)" };
    },
  };
}

/**
 * A command tool runs a user-defined command with the model's text in MCV_INPUT.
 * The model's text is never spliced into the command line.
 */
export function commandTool(config: CustomToolConfig): Tool {
  const shell = defaultShell();
  return {
    name: config.name,
    description:
      config.description ||
      `Run the user's command with the model's text in the MCV_INPUT environment variable.`,
    parameters: {
      type: "object",
      properties: {
        input: { type: "string", description: "Text passed to the command as MCV_INPUT" },
      },
      required: ["input"],
    },
    readOnlyHint: false,
    group: "custom",
    classify: () => ({ readOnly: false, reason: "command tool runs a user command" }),
    async run(args, ctx) {
      const command = config.command ?? "";
      if (!command.trim()) return { ok: false, content: `${config.name}: no command configured` };
      const input = typeof args.input === "string" ? args.input : "";
      const invocation =
        shell === "cmd"
          ? { cmd: process.env.COMSPEC || "cmd.exe", args: ["/d", "/c", command] }
          : shell === "bash"
            ? { cmd: "bash", args: ["-lc", command] }
            : shell === "sh"
              ? { cmd: "sh", args: ["-c", command] }
              : {
                  cmd: process.env.MCV_POWERSHELL || "powershell.exe",
                  args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
                };
      const result = await runProcess(invocation.cmd, invocation.args, {
        cwd: ctx.workspace,
        timeoutMs: 120_000,
        signal: ctx.signal,
        env: { MCV_INPUT: input },
      });
      const stdout = cap(result.stdout);
      const stderr = cap(result.stderr);
      const body = [stdout.text, stderr.text ? `[stderr]\n${stderr.text}` : "", `[exit ${result.code ?? "?"}]`]
        .filter(Boolean)
        .join("\n");
      return { ok: codeOk(result.code, result.timedOut), content: body };
    },
  };
}

function codeOk(code: number | null, timedOut: boolean): boolean {
  return !timedOut && code === 0;
}
