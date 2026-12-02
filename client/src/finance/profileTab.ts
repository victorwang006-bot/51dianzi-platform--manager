export type ProfileTabKey = "profile" | "performance" | "equity";
export function profileTabFromSearch(search: string): ProfileTabKey {
  const values = new URLSearchParams(search).getAll("tab");
  if (values.length !== 1) return "profile";
  const value = values[0];
  return value === "profile" || value === "performance" || value === "equity" ? value : "profile";
}
