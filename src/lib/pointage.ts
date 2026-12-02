export type AppConfig = {
  CLOUD_URL: string;
  BOT_TOKEN: string;
  TG_CHAT_ID: string;
  APP_URL: string;
  ADMIN_HASH: string;
};
export type Worker = { id: string; name: string; pin: string };
export type LogType = "in" | "out" | "permit";
export type LogEntry = { id: string; workerId: string; name: string; type: LogType; at: number; photo?: string; note?: string };

export const TYPE_LABEL: Record<LogType, string> = { in: "دخول", out: "خروج", permit: "تصريح بالخروج" };
const LS_KEY = "pointage_config";

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

type Initial = Partial<AppConfig> & { ADMIN_PASSWORD?: string };

export async function loadLocalConfig(): Promise<AppConfig> {
  const init = ((window as unknown as { APP_CONFIG?: Initial }).APP_CONFIG ?? {}) as Initial;
  const base: AppConfig = {
    CLOUD_URL: init.CLOUD_URL ?? "",
    BOT_TOKEN: init.BOT_TOKEN ?? "",
    TG_CHAT_ID: init.TG_CHAT_ID || "7093877758",
    APP_URL: init.APP_URL || window.location.origin,
    ADMIN_HASH: init.ADMIN_HASH ?? (await sha256(init.ADMIN_PASSWORD ?? "admin1234")),
  };
  try {
    const saved = JSON.parse(localStorage.getItem(LS_KEY) ?? "{}") as Partial<AppConfig>;
    return { ...base, ...saved };
  } catch {
    return base;
  }
}

export function saveLocalConfig(c: AppConfig) {
  localStorage.setItem(LS_KEY, JSON.stringify(c));
}

function dbUrl(c: AppConfig, path: string) {
  return `${c.CLOUD_URL.replace(/\/+$/, "")}/pointage/${path}.json`;
}

export async function dbGet<T>(c: AppConfig, path: string): Promise<T | null> {
  if (!c.CLOUD_URL) throw new Error("no cloud");
  const r = await fetch(dbUrl(c, path));
  if (!r.ok) throw new Error(`Firebase ${r.status}`);
  return (await r.json()) as T | null;
}

export async function dbPut(c: AppConfig, path: string, value: unknown, method: "PUT" | "PATCH" | "DELETE" = "PUT") {
  if (!c.CLOUD_URL) throw new Error("no cloud");
  const r = await fetch(dbUrl(c, path), { method, body: method === "DELETE" ? null : JSON.stringify(value) });
  if (!r.ok) throw new Error(`Firebase ${r.status}`);
}

export async function tgSend(c: AppConfig, text: string, token = c.BOT_TOKEN) {
  if (!token || !c.TG_CHAT_ID) throw new Error("Telegram not configured");
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: c.TG_CHAT_ID, text, parse_mode: "HTML" }),
  });
  const j = (await r.json()) as { ok: boolean; description?: string };
  if (!j.ok) throw new Error(j.description ?? "Telegram error");
}

export async function tgPhoto(c: AppConfig, dataUrl: string, caption: string) {
  if (!c.BOT_TOKEN || !c.TG_CHAT_ID) return;
  const blob = await (await fetch(dataUrl)).blob();
  const fd = new FormData();
  fd.append("chat_id", c.TG_CHAT_ID);
  fd.append("caption", caption);
  fd.append("photo", blob, "photo.jpg");
  await fetch(`https://api.telegram.org/bot${c.BOT_TOKEN}/sendPhoto`, { method: "POST", body: fd });
}

export function makeOtp(): string {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String((a[0] ?? 0) % 1000000).padStart(6, "0");
}

/** Which changed fields require OTP confirmation. */
export function sensitiveChanges(prev: AppConfig, next: AppConfig, passwordChanged: boolean): string[] {
  const out: string[] = [];
  if (passwordChanged) out.push("كلمة المرور");
  if (prev.BOT_TOKEN !== next.BOT_TOKEN) out.push("BOT_TOKEN");
  if (prev.CLOUD_URL !== next.CLOUD_URL) out.push("CLOUD_URL");
  if (prev.APP_URL !== next.APP_URL) out.push("APP_URL");
  return out;
}
