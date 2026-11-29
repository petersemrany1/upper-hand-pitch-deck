export const folders = [
  { id: "general", name: "General" },
  { id: "team", name: "Team & permissions" },
  { id: "training", name: "Team training" },
  { id: "partners", name: "View as partner" },
  { id: "phones", name: "Phone numbers" },
  { id: "messages", name: "Automatic lead texts" },
  { id: "notifications", name: "Notifications" },
  { id: "routing", name: "Lead routing" },
  { id: "tools", name: "Data & logs" },
] as const;

export type SettingsFolder = (typeof folders)[number]["id"];
export function settingsFolder(value: unknown): SettingsFolder {
  return folders.find((folder) => folder.id === value)?.id ?? "general";
}
