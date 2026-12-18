// Assistente IA di SecretVolution: piccolo servizio che sta davanti a Ollama.
// Node 22, nessuna dipendenza. Ascolta solo su 127.0.0.1: da internet si passa da Caddy (HTTPS).
// Non salva il testo delle domande: in memoria tiene solo i contatori per IP.
import http from "node:http";
import { readFile } from "node:fs/promises";

const C = {
  port: +(process.env.PORT || 8787),
  ollama: process.env.OLLAMA_URL || "http://127.0.0.1:11434",
  model: process.env.MODELLO || "qwen3.5:4b",
  origini: (process.env.ORIGINI || "https://secretvolution.com,https://www.secretvolution.com").split(",").map((s) => s.trim()),
  sito: process.env.SITO || "https://secretvolution.com",
  cartellaSito: process.env.CARTELLA_SITO || "", // se impostata, legge i contenuti dai file locali
  perOra: +(process.env.DOMANDE_ORA || 20),
  perMinuto: +(process.env.DOMANDE_MINUTO || 4),
  inParallelo: +(process.env.IN_PARALLELO || 1),
  codaMax: +(process.env.CODA_MAX || 6),
  maxTokens: +(process.env.MAX_TOKENS || 350),
  ctx: +(process.env.CONTESTO_TOKEN || 4096),
};

/* ---------- conoscenza dal sito (aggiornata ogni ora) ---------- */
let kb = [];
const STOP = new Set("il lo la i gli le un una uno di da in con su per tra fra e o ma che chi non è sono come cosa mi ti si ci vi del della dei delle al alla ai alle nel nella nei sul sulla posso devo può fare mio mia miei nostra nostro ho hai ha abbiamo quali quale quanto dove quando anche più se".split(" "));
const parole = (s) => (s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]{3,}/g) || []).filter((w) => !STOP.has(w)).map((w) => w.slice(0, 6));
async function aggiornaConoscenza() {
  try {
    const testi = await Promise.all(["/llms-full.txt", "/assets/ia/conoscenza.txt"].map((p) => C.cartellaSito
      ? readFile(C.cartellaSito + p, "utf8").catch(() => "")
      : fetch(C.sito + p, { signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.text() : "")).catch(() => "")));
    const nuovo = [];
    testi.join("\n").split(/\n(?=## )/).forEach((s) => {
      s = s.trim(); if (!s.startsWith("## ")) return;
      const t = s.split("\n")[0].slice(3), u = (s.match(/URL: (\S+)/) || [])[1] || "";
      nuovo.push({ t, u, x: s.replace(/^##.*\n/, "").replace(/URL: \S+\n?/, "").trim(), k: parole(s), tk: parole(t) });
    });
    if (nuovo.length) kb = nuovo;
    console.log(`conoscenza: ${kb.length} sezioni`);
  } catch (e) { console.error("conoscenza non aggiornata:", e.message); }
}
function contesto(q) {
  const qk = parole(q);
  const sc = kb.map((d) => { let s = 0; for (const w of qk) { if (d.k.includes(w)) s += 1; if (d.tk.includes(w)) s += 2; } return { d, s }; }).sort((a, b) => b.s - a.s);
  const top = sc.length ? sc[0].s : 0;
  const scelti = sc.filter((x) => x.s > 0 && x.s >= top * 0.6).slice(0, 2).map((x) => x.d);
  const chi = kb.find((d) => /Chi è Francesco/.test(d.t));
  if (chi && !scelti.includes(chi)) scelti.push(chi);
  return { testo: scelti.map((d) => `### ${d.t}\nPagina: ${d.u}\n${d.x.slice(0, 1500)}`).join("\n\n").slice(0, +(process.env.CONTESTO_CARATTERI || 4500)), fonti: scelti.filter((d) => d.u && !/\/privacy\/$/.test(d.u)) };
}

const SISTEMA = "Sei l'assistente del sito SecretVolution di Francesco Gasparinetti, consulente AI per PMI italiane. " +
  "Rispondi sempre in italiano, dando del tu, in modo concreto e breve: al massimo 150 parole, frasi semplici, eventualmente un elenco puntato. " +
  "Per le domande su SecretVolution, servizi, prezzi e contatti usa solo le informazioni del CONTESTO; se non ci sono, dillo e suggerisci di scrivere a Francesco. " +
  "Puoi spiegare in modo generale come usare l'intelligenza artificiale in azienda, ma non inventare prezzi, clienti, numeri, scadenze di legge o servizi. " +
  "Non dare consulenza legale: per GDPR e AI Act ricorda che la verifica va fatta con un avvocato o un DPO. Non chiedere dati personali. " +
  "Se la domanda non riguarda l'AI, il lavoro in azienda o SecretVolution, rispondi gentilmente che puoi aiutare solo su questi temi.";

/* ---------- limiti di uso ---------- */
const conti = new Map(); // ip -> [timestamp...] ultimi 60 minuti
function permesso(ip) {
  const ora = Date.now(), l = (conti.get(ip) || []).filter((t) => ora - t < 3600e3);
  if (l.length >= C.perOra || l.filter((t) => ora - t < 60e3).length >= C.perMinuto) { conti.set(ip, l); return false; }
  l.push(ora); conti.set(ip, l); return true;
}
setInterval(() => { const ora = Date.now(); for (const [ip, l] of conti) if (!l.some((t) => ora - t < 3600e3)) conti.delete(ip); }, 600e3).unref();

let attivi = 0; const coda = [];
const prendi = () => new Promise((ok) => { if (attivi < C.inParallelo) { attivi++; ok(); } else coda.push(ok); });
const lascia = () => { const n = coda.shift(); if (n) n(); else attivi--; };

/* ---------- HTTP ---------- */
function cors(req, res) {
  const o = req.headers.origin;
  if (o && C.origini.includes(o)) { res.setHeader("Access-Control-Allow-Origin", o); res.setHeader("Vary", "Origin"); }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Max-Age", "86400");
}
function errore(res, code, msg) { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify({ errore: msg })); }
function leggi(req, max) {
  return new Promise((ok, ko) => { let b = ""; req.setEncoding("utf8");
    req.on("data", (d) => { b += d; if (b.length > max) { ko(new Error("troppo lungo")); req.destroy(); } });
    req.on("end", () => ok(b)); req.on("error", ko); });
}
function pulisci(messaggi) {
  if (!Array.isArray(messaggi) || !messaggi.length) return null;
  const m = messaggi.slice(-5).filter((x) => x && (x.role === "user" || x.role === "assistant") && typeof x.content === "string")
    .map((x) => ({ role: x.role, content: x.content.slice(0, x.role === "user" ? 800 : 1200) }));
  return m.length && m[m.length - 1].role === "user" && m[m.length - 1].content.trim() ? m : null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url.replace(/^\/api\/ia(?=\/)/, ""), "http://x");
  cors(req, res);
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  if (req.method === "GET" && url.pathname === "/salute") {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ ok: true, modello: C.model, coda: coda.length, sezioni: kb.length }));
  }
  if (req.method !== "POST" || url.pathname !== "/chiedi") return errore(res, 404, "non trovato");
  if (!req.headers.origin || !C.origini.includes(req.headers.origin)) return errore(res, 403, "origine non ammessa");
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress;
  if (!permesso(ip)) return errore(res, 429, "Hai fatto molte domande in poco tempo. Riprova tra qualche minuto o scrivi a Francesco.");
  if (coda.length >= C.codaMax) return errore(res, 503, "L'assistente è molto richiesto in questo momento. Riprova tra un minuto.");

  let msgs;
  try { msgs = pulisci(JSON.parse(await leggi(req, 12000)).messaggi); } catch { return errore(res, 400, "richiesta non valida"); }
  if (!msgs) return errore(res, 400, "domanda mancante");

  const domande = msgs.filter((m) => m.role === "user").map((m) => m.content).join(" ");
  const c = contesto(domande);
  const ctrl = new AbortController();
  let finito = false;
  res.on("close", () => { if (!finito) ctrl.abort(); });

  await prendi();
  if (ctrl.signal.aborted) return lascia();
  try {
    const r = await fetch(C.ollama + "/api/chat", {
      method: "POST", signal: ctrl.signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: C.model, stream: true, think: false, keep_alive: "24h",
        options: { temperature: 0.4, top_p: 0.9, num_predict: C.maxTokens, num_ctx: C.ctx },
        messages: [{ role: "system", content: SISTEMA + "\n\nCONTESTO:\n" + (c.testo || "(nessuna informazione specifica trovata)") }, ...msgs],
      }),
    });
    if (!r.ok || !r.body) throw new Error("ollama " + r.status);
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no",
      "X-Fonti": encodeURIComponent(JSON.stringify(c.fonti.slice(0, 2).map((d) => ({ t: d.t, u: d.u })))), "Access-Control-Expose-Headers": "X-Fonti" });
    const dec = new TextDecoder(); let buf = "";
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const riga = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!riga) continue;
        try { const j = JSON.parse(riga); if (j.message && j.message.content) res.write(j.message.content); } catch {}
      }
    }
    finito = true; res.end();
  } catch (e) {
    finito = true;
    if (!res.headersSent) errore(res, 502, "L'assistente non è disponibile in questo momento.");
    else res.end();
    if (e.name !== "AbortError") console.error("errore generazione:", e.message);
  } finally { lascia(); }
});

server.requestTimeout = 180000;
server.listen(C.port, "127.0.0.1", () => console.log(`assistente su 127.0.0.1:${C.port}, modello ${C.model}`));
aggiornaConoscenza(); setInterval(aggiornaConoscenza, 3600e3).unref();
