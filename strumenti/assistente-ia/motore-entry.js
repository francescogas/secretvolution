// Worker dell'assistente IA locale di SecretVolution.
// Gira tutto nel browser del visitatore con WebGPU (WebLLM, Apache 2.0).
// Nessun testo dell'utente lascia il dispositivo: dalla rete arrivano solo i pesi del modello.
import { CreateMLCEngine, prebuiltAppConfig } from "@mlc-ai/web-llm";

let engine = null;
let busy = false;

function post(type, data) { self.postMessage(Object.assign({ type }, data || {})); }

self.onmessage = async (e) => {
  const m = e.data || {};
  try {
    if (m.type === "load") {
      if (!prebuiltAppConfig.model_list.some((x) => x.model_id === m.model)) throw new Error("Modello non disponibile: " + m.model);
      engine = await CreateMLCEngine(m.model, {
        initProgressCallback: (p) => post("progress", { progress: p.progress || 0, text: p.text || "" }),
      });
      post("ready", { model: m.model });
    } else if (m.type === "ask") {
      if (!engine) throw new Error("Modello non caricato");
      if (busy) return;
      busy = true;
      const stream = await engine.chat.completions.create({
        messages: m.messages,
        stream: true,
        temperature: 0.3,
        top_p: 0.85,
        max_tokens: 420,
        extra_body: { enable_thinking: false },
      });
      let out = "";
      for await (const chunk of stream) {
        const d = chunk.choices && chunk.choices[0] && chunk.choices[0].delta && chunk.choices[0].delta.content;
        if (d) { out += d; post("token", { text: out }); }
      }
      busy = false;
      post("done", { text: out });
    } else if (m.type === "stop") {
      if (engine) engine.interruptGenerate();
    }
  } catch (err) {
    busy = false;
    post("error", { message: String((err && err.message) || err) });
  }
};
