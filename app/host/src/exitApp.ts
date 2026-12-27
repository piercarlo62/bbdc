import { invoke } from "@tauri-apps/api/core";

/**
 * Quit the desktop app. The host schedules a pending update installer first, so the app must go:
 * it waits for this process to disappear before replacing the executable.
 */
export async function exitApp(): Promise<void> {
  try {
    await invoke("quit_app");
  } catch {
    /* not running in the desktop shell */
  }
}
