/** Flatten Archipelago `PrintJSON.data` parts into a single display string. */
export function printJsonDataText(data: unknown): string {
  if (!Array.isArray(data)) return "";
  const parts: string[] = [];
  for (const part of data) {
    if (typeof part === "string") {
      parts.push(part);
      continue;
    }
    if (part === null || typeof part !== "object") continue;
    const o = part as Record<string, unknown>;
    if (typeof o.text === "string" && o.text.length > 0) {
      parts.push(o.text);
    }
  }
  return parts.join("");
}

export type HintFeedbackPacket = {
  cmd: string;
  type?: string;
  text?: string;
  original_cmd?: string;
  data?: unknown;
};

/** Server text to show after a hint request, or null if this packet is unrelated. */
export function hintRequestFeedbackFromPacket(packet: unknown): string | null {
  if (packet === null || typeof packet !== "object" || !("cmd" in packet)) return null;
  const p = packet as HintFeedbackPacket;
  if (p.cmd === "InvalidPacket") {
    const original = p.original_cmd;
    if (original === "Say" || original === "CreateHints" || original === undefined) {
      return typeof p.text === "string" && p.text.length > 0 ? p.text : "The server refused the hint request.";
    }
    return null;
  }
  if (p.cmd !== "PrintJSON") return null;
  const text = printJsonDataText(p.data).trim();
  if (!text) return null;
  if (p.type === "CommandResult" || p.type === "Hint" || p.type === "ServerChat") {
    return text;
  }
  return null;
}
