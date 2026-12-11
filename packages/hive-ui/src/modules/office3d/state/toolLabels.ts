import i18n from "@/i18n";
// Textos en office.json → «tools» (la clave de cron.create es cron_create).
const FRIENDLY_TOOLS = new Set(["task_delegate", "task_status", "web_search", "web_fetch", "browser_navigate", "browser_click", "browser_type", "browser_screenshot", "computer_use_task", "browser_extract", "fs_read", "fs_write", "fs_exists", "exec", "search_knowledge", "a2ui_create_surface", "a2ui_update_components", "a2ui_update_data_model", "memory_write", "memory_read", "memory_search", "save_note", "cron.create", "notify", "report_progress"]);

export function humanizeTool(name: string | null | undefined): string | null {
  if (!name) return null;
  if (FRIENDLY_TOOLS.has(name)) return i18n.t(`office:tools.${name.replace(".", "_")}`);
  const prefix = name.split("__")[0];
  if (prefix && prefix !== name) return i18n.t("office:tools.using", { name: prefix });
  const spaced = name.replace(/[_.]+/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
