// Kräv kod i stämpelterminalen (migration 0233, timereport.md): what the
// stamp terminal and the phone's Stämpla share around the employee's
// four-digit code. Every request made for the employee carries the
// bevistoken a right (or newly chosen) code gave, in PIN_HEADER.

export const PIN_LENGTH = 4;
export const PIN_HEADER = "X-Terminal-Pin-Token";

export type PinMode = "enter" | "choose" | "repeat";

export const PIN_PROMPTS: Record<PinMode, string> = { enter: "Ange din kod", choose: "Välj en kod", repeat: "Upprepa koden" };

export function lockedText(lockedUntil: string) {
  const time = new Date(lockedUntil).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
  return `För många felaktiga försök — koden är spärrad till kl. ${time}. Försök igen då, eller be en administratör nollställa koden.`;
}
