# Assistente IA locale

Il box in home può attivare un piccolo modello linguistico che gira **nel browser del visitatore** con WebGPU, tramite [WebLLM](https://github.com/mlc-ai/web-llm) (Apache 2.0). Nessuna chiave API, nessun server: le domande non lasciano il dispositivo.

- `assets/ia/assistente.js`: interfaccia, scelta del modello, ricerca nei contenuti del sito, prompt.
- `assets/ia/motore.js`: worker con WebLLM (generato da questa cartella, non modificarlo a mano).
- `assets/ia/conoscenza.txt`: fatti della home (prezzi, contatti, chi è Francesco). Le guide arrivano da `/llms-full.txt`.

Modelli: Qwen3.5 2B su computer, Qwen3.5 0.8B su telefono o con poca memoria (Apache 2.0). I pesi arrivano da Hugging Face, le librerie WebGPU da GitHub.

Per aggiornare WebLLM: cambia la versione in `package.json`, poi `npm install && npm run build`.
Se cambi prezzi o servizi in home, aggiorna anche `assets/ia/conoscenza.txt`.
