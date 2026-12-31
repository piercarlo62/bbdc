/**
 * The models whose packs carry an n-gram (PLE) table and therefore accept `--ple-io`.
 *
 * Basalt's data/flags.toml lists exactly these architecture ids: qwen4exp (Qwen4-35B-A3B and
 * Qwen3.8-Flash-Next), deepseek41 (DeepSeek-V4.1-Flash) and hy4flash (Hy4-flash). A flag the pack
 * does not have makes the engine refuse to load, so it must never be written for the others.
 */
const NGRAM_PACKS = ["qwen4", "qwen3.8-flash", "deepseek-v4.1", "hy4.1-flash", "hy4-flash"];

/** True when the pack file looks like one of the n-gram models (name matching, case-insensitive). */
export function hasNgramTable(modelFile: string): boolean {
  const name = modelFile.replace(/\.basalt$/i, "").toLowerCase();
  return NGRAM_PACKS.some((pack) => name.includes(pack));
}
