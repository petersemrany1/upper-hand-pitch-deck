export const folders = [
  { id: "general", name: "General" },
  { id: "team", name: "Team & permissions" },
  { id: "training", name: "Team training" },
  { id: "partners", name: "View as partner" },
  { id: "phones", name: "Phone numbers" },
  { id: "notifications", name: "Notifications" },
  { id: "routing", name: "Lead routing" },
  { id: "prices", name: "Booking prices" },
  { id: "recordings", name: "Call recordings" },
  { id: "tools", name: "Data & logs" },
] as const;

export type SettingsFolder = (typeof folders)[number]["id"];
export function settingsFolder(value: unknown): SettingsFolder {
  return folders.find((folder) => folder.id === value)?.id ?? "general";
}
