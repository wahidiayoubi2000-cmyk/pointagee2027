import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type AppConfig, type LogEntry, type LogType, type Worker, TYPE_LABEL,
  dbGet, dbPut, loadLocalConfig, makeOtp, saveLocalConfig, sensitiveChanges, sha256, tgPhoto, tgSend,
} from "@/lib/pointage";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Pointage Pro - نظام الحضور" },
      { name: "description", content: "سجّل دخول وخروج العمال وتصاريح الخروج مع مزامنة فورية بين كل الأجهزة." },
      { property: "og:title", content: "Pointage Pro - نظام الحضور" },
      { property: "og:description", content: "سجّل دخول وخروج العمال وتصاريح الخروج مع مزامنة فورية بين كل الأجهزة." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const QUEUE_KEY = "pointage_queue";
const CACHE_KEY = "pointage_cache";
const fmt = (t: number) => new Date(t).toLocaleString("ar-MA", { dateStyle: "short", timeStyle: "short" });
const inputCls = "w-full rounded-xl border border-input bg-secondary px-4 py-3 text-foreground outline-hidden focus:ring-2 focus:ring-ring";

function Index() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [workers, setWorkers] = useState<Record<string, Worker>>({});
  const [logs, setLogs] = useState<Record<string, LogEntry>>({});
  const [online, setOnline] = useState(false);
  const [view, setView] = useState<"worker" | "admin">("worker");

  useEffect(() => {
    loadLocalConfig().then((c) => {
      setCfg(c);
      try {
        const cache = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}") as { w?: Record<string, Worker>; l?: Record<string, LogEntry> };
        if (cache.w) setWorkers(cache.w);
        if (cache.l) setLogs(cache.l);
      } catch { /* ignore */ }
    });
  }, []);

  const sync = useCallback(async (c: AppConfig) => {
    if (!c.CLOUD_URL || !navigator.onLine) { setOnline(false); return; }
    try {
      const queue = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]") as LogEntry[];
      for (const e of queue) await dbPut(c, `logs/${e.id}`, e);
      localStorage.setItem(QUEUE_KEY, "[]");
      const [w, l, remote] = await Promise.all([
        dbGet<Record<string, Worker>>(c, "workers"),
        dbGet<Record<string, LogEntry>>(c, "logs"),
        dbGet<Partial<AppConfig>>(c, "config"),
      ]);
      setWorkers(w ?? {});
      setLogs(l ?? {});
      localStorage.setItem(CACHE_KEY, JSON.stringify({ w: w ?? {}, l: l ?? {} }));
      if (remote) {
        const merged = { ...c, ...remote, CLOUD_URL: c.CLOUD_URL };
        if (JSON.stringify(merged) !== JSON.stringify(c)) { saveLocalConfig(merged); setCfg(merged); }
      }
      setOnline(true);
    } catch { setOnline(false); }
  }, []);

  useEffect(() => {
    if (!cfg) return;
    void sync(cfg);
    const t = setInterval(() => void sync(cfg), 5000);
    const on = () => void sync(cfg);
    window.addEventListener("online", on);
    window.addEventListener("offline", () => setOnline(false));
    return () => { clearInterval(t); window.removeEventListener("online", on); };
  }, [cfg, sync]);

  if (!cfg) return <div className="flex min-h-screen items-center justify-center text-muted-foreground">جارٍ التحميل…</div>;

  return (
    <div className="min-h-screen">
      <header className="glass sticky top-0 z-10 rounded-none border-x-0 border-t-0">
        <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-extrabold"><span className="text-gold">Pointage Pro</span> - نظام الحضور</h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${online ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}>
              <span className={`size-2 rounded-full ${online ? "bg-success animate-pulse" : "bg-destructive"}`} />
              {online ? "متصل بالسحابة" : "غير متصل"}
            </span>
            <button onClick={() => setView(view === "worker" ? "admin" : "worker")} className="rounded-full border border-gold/40 px-3 py-1 text-xs font-semibold text-gold hover:bg-gold/10">
              {view === "worker" ? "الإدارة" : "الحضور"}
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">
        {view === "worker"
          ? <WorkerPanel cfg={cfg} workers={workers} logs={logs} online={online} onLogged={(e) => setLogs((p) => ({ ...p, [e.id]: e }))} />
          : <AdminPanel cfg={cfg} setCfg={setCfg} workers={workers} logs={logs} online={online} refresh={() => sync(cfg)} />}
      </main>
    </div>
  );
}

function Camera({ onShot }: { onShot: (d: string | null) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let stream: MediaStream | null = null;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: "user" } })
      .then((s) => { stream = s; if (ref.current) ref.current.srcObject = s; })
      .catch(() => setErr("الكاميرا غير متاحة"));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);
  const snap = () => {
    const v = ref.current; if (!v || !v.videoWidth) return onShot(null);
    const c = document.createElement("canvas"); const w = 320; c.width = w; c.height = (v.videoHeight / v.videoWidth) * w;
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    onShot(c.toDataURL("image/jpeg", 0.6));
  };
  if (err) return <p className="text-center text-sm text-muted-foreground">{err}</p>;
  return (
    <div className="space-y-2">
      <video ref={ref} autoPlay playsInline muted className="mx-auto aspect-video w-full max-w-sm rounded-xl bg-secondary object-cover" />
      <button onClick={snap} className="w-full rounded-xl bg-secondary py-2 text-sm font-semibold">التقاط صورة التحقق</button>
    </div>
  );
}

function WorkerPanel({ cfg, workers, logs, online, onLogged }: { cfg: AppConfig; workers: Record<string, Worker>; logs: Record<string, LogEntry>; online: boolean; onLogged: (e: LogEntry) => void }) {
  const [wid, setWid] = useState("");
  const [pin, setPin] = useState("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [cam, setCam] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const record = async (type: LogType) => {
    const w = workers[wid.trim()];
    if (!w || w.pin !== pin.trim()) { setMsg({ ok: false, text: "رقم العامل أو الرمز السري غير صحيح" }); return; }
    if (type === "permit" && !note.trim()) { setMsg({ ok: false, text: "اكتب سبب تصريح الخروج" }); return; }
    setBusy(true);
    const e: LogEntry = { id: `${Date.now()}_${w.id}`, workerId: w.id, name: w.name, type, at: Date.now(), ...(photo ? { photo } : {}), ...(type === "permit" ? { note: note.trim() } : {}) };
    try {
      if (!online) throw new Error("offline");
      await dbPut(cfg, `logs/${e.id}`, e);
    } catch {
      const q = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]") as LogEntry[];
      localStorage.setItem(QUEUE_KEY, JSON.stringify([...q, e]));
    }
    onLogged(e);
    const text = `🕒 <b>${TYPE_LABEL[type]}</b>\n👷 ${w.name} (${w.id})\n📅 ${fmt(e.at)}${e.note ? `\n📝 ${e.note}` : ""}`;
    tgSend(cfg, text).catch(() => {});
    if (photo) tgPhoto(cfg, photo, `${TYPE_LABEL[type]} - ${w.name}`).catch(() => {});
    setMsg({ ok: true, text: `تم تسجيل ${TYPE_LABEL[type]} لـ ${w.name} ✓` });
    setPin(""); setNote(""); setPhoto(null); setCam(false); setBusy(false);
  };

  const recent = Object.values(logs).sort((a, b) => b.at - a.at).slice(0, 8);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <section className="glass space-y-4 rounded-3xl p-6">
        <h2 className="text-xl font-bold">تسجيل الحضور</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <input className={inputCls} placeholder="رقم العامل" value={wid} onChange={(e) => setWid(e.target.value)} inputMode="numeric" />
          <input className={inputCls} placeholder="الرمز السري PIN" type="password" value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" />
        </div>
        <input className={inputCls} placeholder="سبب تصريح الخروج (للتصريح فقط)" value={note} onChange={(e) => setNote(e.target.value)} />
        {cam ? <Camera onShot={(d) => { setPhoto(d); if (d) setCam(false); }} /> : (
          <button onClick={() => setCam(true)} className="w-full rounded-xl border border-dashed border-gold/40 py-2 text-sm text-gold">
            {photo ? "✓ تم التقاط الصورة — إعادة" : "📷 إضافة صورة تحقق (اختياري)"}
          </button>
        )}
        {photo && <img src={photo} alt="صورة التحقق" className="mx-auto h-24 rounded-lg" />}
        <div className="grid gap-3 sm:grid-cols-3">
          <button disabled={busy} onClick={() => record("in")} className="rounded-2xl bg-success py-4 text-lg font-extrabold text-primary-foreground disabled:opacity-50">دخول</button>
          <button disabled={busy} onClick={() => record("out")} className="rounded-2xl bg-destructive py-4 text-lg font-extrabold text-destructive-foreground disabled:opacity-50">خروج</button>
          <button disabled={busy} onClick={() => record("permit")} className="rounded-2xl bg-primary py-4 text-lg font-extrabold text-primary-foreground disabled:opacity-50">تصريح بالخروج</button>
        </div>
        {msg && <p role="status" className={`rounded-xl p-3 text-center font-semibold ${msg.ok ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}>{msg.text}</p>}
      </section>
      <aside className="glass rounded-3xl p-6">
        <h3 className="mb-3 font-bold text-gold">آخر التسجيلات</h3>
        <LogList logs={recent} />
      </aside>
    </div>
  );
}

function LogList({ logs }: { logs: LogEntry[] }) {
  if (!logs.length) return <p className="text-sm text-muted-foreground">لا توجد تسجيلات بعد</p>;
  return (
    <ul className="space-y-2">
      {logs.map((l) => (
        <li key={l.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-secondary p-2">
          {l.photo ? <img src={l.photo} alt="" className="size-9 shrink-0 rounded-lg object-cover" /> : <span className="size-9 shrink-0 rounded-lg bg-muted" />}
          <div className="min-w-0"><p className="truncate text-sm font-semibold">{l.name}</p><p className="truncate text-xs text-muted-foreground">{fmt(l.at)}{l.note ? ` · ${l.note}` : ""}</p></div>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${l.type === "in" ? "bg-success/15 text-success" : l.type === "out" ? "bg-destructive/15 text-destructive" : "bg-gold/15 text-gold"}`}>{TYPE_LABEL[l.type]}</span>
        </li>
      ))}
    </ul>
  );
}

function AdminPanel({ cfg, setCfg, workers, logs, online, refresh }: { cfg: AppConfig; setCfg: (c: AppConfig) => void; workers: Record<string, Worker>; logs: Record<string, LogEntry>; online: boolean; refresh: () => Promise<void> }) {
  const [authed, setAuthed] = useState(false);
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"logs" | "workers" | "settings">("logs");

  if (!authed) return (
    <form className="glass mx-auto max-w-sm space-y-4 rounded-3xl p-6" onSubmit={async (e) => {
      e.preventDefault();
      if ((await sha256(pw)) === cfg.ADMIN_HASH) { setAuthed(true); setErr(""); } else setErr("كلمة المرور غير صحيحة");
    }}>
      <h2 className="text-xl font-bold">دخول الإدارة</h2>
      <input className={inputCls} type="password" placeholder="كلمة مرور المسؤول" value={pw} onChange={(e) => setPw(e.target.value)} />
      {err && <p className="text-sm text-destructive">{err}</p>}
      <button className="w-full rounded-xl bg-primary py-3 font-bold text-primary-foreground">دخول</button>
    </form>
  );

  const tabs = [["logs", "السجل"], ["workers", "العمال"], ["settings", "الإعدادات"]] as const;
  return (
    <div className="space-y-4">
      <div className="glass flex gap-2 rounded-2xl p-2">
        {tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`flex-1 rounded-xl py-2 text-sm font-bold ${tab === k ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{l}</button>)}
        <button onClick={() => setAuthed(false)} className="rounded-xl px-3 text-sm text-muted-foreground">خروج</button>
      </div>
      {tab === "logs" && <LogsTab cfg={cfg} logs={logs} refresh={refresh} />}
      {tab === "workers" && <WorkersTab cfg={cfg} workers={workers} online={online} refresh={refresh} />}
      {tab === "settings" && <SettingsTab cfg={cfg} setCfg={setCfg} />}
    </div>
  );
}

function LogsTab({ cfg, logs, refresh }: { cfg: AppConfig; logs: Record<string, LogEntry>; refresh: () => Promise<void> }) {
  const list = Object.values(logs).sort((a, b) => b.at - a.at);
  const exportCsv = () => {
    const rows = [["العامل", "الرقم", "النوع", "الوقت", "ملاحظة"], ...list.map((l) => [l.name, l.workerId, TYPE_LABEL[l.type], fmt(l.at), l.note ?? ""])];
    const blob = new Blob(["\ufeff" + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "pointage.csv"; a.click();
  };
  return (
    <section className="glass rounded-3xl p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">سجل الحضور ({list.length})</h2>
        <div className="flex gap-2">
          <button onClick={exportCsv} className="rounded-xl bg-secondary px-3 py-2 text-sm">تصدير CSV</button>
          <button onClick={async () => { if (confirm("حذف كل السجلات؟")) { await dbPut(cfg, "logs", null, "DELETE").catch(() => {}); await refresh(); } }} className="rounded-xl bg-destructive/20 px-3 py-2 text-sm text-destructive">مسح السجل</button>
        </div>
      </div>
      <LogList logs={list} />
    </section>
  );
}

function WorkersTab({ cfg, workers, online, refresh }: { cfg: AppConfig; workers: Record<string, Worker>; online: boolean; refresh: () => Promise<void> }) {
  const [w, setW] = useState<Worker>({ id: "", name: "", pin: "" });
  const [err, setErr] = useState("");
  const save = async () => {
    if (!w.id.trim() || !w.name.trim() || w.pin.trim().length < 4) { setErr("أدخل الرقم والاسم ورمزاً من 4 أرقام على الأقل"); return; }
    if (!/^[\w-]+$/.test(w.id.trim())) { setErr("رقم العامل يجب أن يحتوي على أرقام أو حروف فقط"); return; }
    try { await dbPut(cfg, `workers/${w.id.trim()}`, { id: w.id.trim(), name: w.name.trim(), pin: w.pin.trim() }); setW({ id: "", name: "", pin: "" }); setErr(""); await refresh(); }
    catch { setErr("تعذر الحفظ — تحقق من رابط Firebase والاتصال"); }
  };
  return (
    <section className="glass space-y-4 rounded-3xl p-6">
      <h2 className="text-lg font-bold">إدارة العمال</h2>
      {!online && <p className="text-sm text-destructive">يجب الاتصال بالسحابة لتعديل العمال.</p>}
      <div className="grid gap-3 sm:grid-cols-4">
        <input className={inputCls} placeholder="رقم العامل" value={w.id} onChange={(e) => setW({ ...w, id: e.target.value })} />
        <input className={inputCls} placeholder="الاسم الكامل" value={w.name} onChange={(e) => setW({ ...w, name: e.target.value })} />
        <input className={inputCls} placeholder="PIN" value={w.pin} onChange={(e) => setW({ ...w, pin: e.target.value })} />
        <button onClick={save} className="rounded-xl bg-primary font-bold text-primary-foreground">حفظ</button>
      </div>
      {err && <p className="text-sm text-destructive">{err}</p>}
      <ul className="space-y-2">
        {Object.values(workers).map((x) => (
          <li key={x.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-secondary p-3">
            <span className="truncate"><b>{x.name}</b> <span className="text-muted-foreground">#{x.id}</span></span>
            <div className="flex shrink-0 gap-2">
              <button onClick={() => setW(x)} className="text-sm text-gold">تعديل</button>
              <button onClick={async () => { if (confirm(`حذف ${x.name}؟`)) { await dbPut(cfg, `workers/${x.id}`, null, "DELETE").catch(() => {}); await refresh(); } }} className="text-sm text-destructive">حذف</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SettingsTab({ cfg, setCfg }: { cfg: AppConfig; setCfg: (c: AppConfig) => void }) {
  const [f, setF] = useState({ CLOUD_URL: cfg.CLOUD_URL, BOT_TOKEN: cfg.BOT_TOKEN, TG_CHAT_ID: cfg.TG_CHAT_ID, APP_URL: cfg.APP_URL, newPw: "" });
  const [pending, setPending] = useState<{ otp: string; next: AppConfig; changes: string[]; expires: number } | null>(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const apply = async (next: AppConfig, changes: string[]) => {
    saveLocalConfig(next);
    setCfg(next);
    if (next.CLOUD_URL) await dbPut(next, "config", { BOT_TOKEN: next.BOT_TOKEN, TG_CHAT_ID: next.TG_CHAT_ID, APP_URL: next.APP_URL, ADMIN_HASH: next.ADMIN_HASH }).catch(() => {});
    tgSend(next, `⚙️ <b>تم تحديث الإعدادات</b>\n${changes.join("، ") || "TG_CHAT_ID"}\n📅 ${fmt(Date.now())}`).catch(() => {});
    setMsg({ ok: true, text: "تم حفظ الإعدادات ومزامنتها ✓" });
    setF((p) => ({ ...p, newPw: "" }));
  };

  const submit = async () => {
    setMsg(null);
    const next: AppConfig = { ...cfg, CLOUD_URL: f.CLOUD_URL.trim(), BOT_TOKEN: f.BOT_TOKEN.trim(), TG_CHAT_ID: f.TG_CHAT_ID.trim(), APP_URL: f.APP_URL.trim(), ADMIN_HASH: f.newPw ? await sha256(f.newPw) : cfg.ADMIN_HASH };
    if (f.newPw && f.newPw.length < 6) { setMsg({ ok: false, text: "كلمة المرور يجب أن تكون 6 أحرف على الأقل" }); return; }
    const changes = sensitiveChanges(cfg, next, !!f.newPw);
    if (!changes.length) { await apply(next, []); return; }
    const otp = makeOtp();
    const token = next.BOT_TOKEN || cfg.BOT_TOKEN;
    try {
      await tgSend({ ...cfg, TG_CHAT_ID: next.TG_CHAT_ID }, `🔐 رمز التحقق لـ Pointage Pro: <b>${otp}</b>\nالتغييرات: ${changes.join("، ")}\nصالح لمدة 5 دقائق.`, token);
      setPending({ otp, next, changes, expires: Date.now() + 5 * 60_000 });
      setMsg({ ok: true, text: "تم إرسال رمز من 6 أرقام إلى تيليجرام" });
    } catch (e) {
      setMsg({ ok: false, text: `تعذر إرسال الرمز عبر تيليجرام: ${e instanceof Error ? e.message : ""}` });
    }
  };

  const field = (k: keyof typeof f, label: string, type = "text", ph = "") => (
    <label className="block space-y-1"><span className="text-sm text-muted-foreground">{label}</span>
      <input dir="ltr" className={inputCls} type={type} placeholder={ph} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  );

  return (
    <section className="glass space-y-4 rounded-3xl p-6">
      <h2 className="text-lg font-bold">إعدادات النظام</h2>
      {field("CLOUD_URL", "رابط قاعدة بيانات Firebase (CLOUD_URL)", "url", "https://xxx-default-rtdb.firebaseio.com")}
      {field("BOT_TOKEN", "توكن بوت تيليجرام (BOT_TOKEN)", "password", "123456:ABC...")}
      {field("TG_CHAT_ID", "معرّف محادثة تيليجرام (TG_CHAT_ID)")}
      {field("APP_URL", "رابط التطبيق الحالي (APP_URL)", "url")}
      {field("newPw", "كلمة مرور مسؤول جديدة (اتركها فارغة لعدم التغيير)", "password")}
      <p className="text-xs text-muted-foreground">أي تغيير في كلمة المرور أو التوكن أو رابط Firebase أو رابط التطبيق يتطلب رمز تحقق يُرسل إلى تيليجرام.</p>
      {!pending ? (
        <button onClick={submit} className="w-full rounded-xl bg-primary py-3 font-bold text-primary-foreground">حفظ التغييرات</button>
      ) : (
        <div className="space-y-3 rounded-2xl border border-gold/40 p-4">
          <p className="text-sm">أدخل رمز التحقق المكوّن من 6 أرقام:</p>
          <input dir="ltr" className={`${inputCls} text-center text-2xl tracking-[0.5em]`} maxLength={6} inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          <div className="flex gap-2">
            <button onClick={async () => {
              if (Date.now() > pending.expires) { setPending(null); setMsg({ ok: false, text: "انتهت صلاحية الرمز" }); return; }
              if (code !== pending.otp) { setMsg({ ok: false, text: "رمز التحقق غير صحيح" }); return; }
              await apply(pending.next, pending.changes); setPending(null); setCode("");
            }} className="flex-1 rounded-xl bg-primary py-2 font-bold text-primary-foreground">تأكيد</button>
            <button onClick={() => { setPending(null); setCode(""); }} className="rounded-xl bg-secondary px-4">إلغاء</button>
          </div>
        </div>
      )}
      {msg && <p className={`rounded-xl p-3 text-center text-sm font-semibold ${msg.ok ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}>{msg.text}</p>}
    </section>
  );
}
