# Sito e assistente IA sul VPS di SecretVolution

Il VPS (Hostinger KVM 4) serve tutto `secretvolution.com`:
- il **sito**, copiato da questa repo GitHub e aggiornato da solo ogni 5 minuti (unisci una PR e dopo pochi minuti è online, come con GitHub Pages);
- l'**assistente IA** della home, su `secretvolution.com/api/ia/`, con un modello open source (Qwen3.5 4B) che gira con [Ollama](https://ollama.com). Nessuna API di terzi: le domande non vanno a ChatGPT, Claude o altri, e il testo non viene salvato.

Se l'assistente non risponde, il box passa da solo alle risposte guidate: il sito non si rompe.

## Come è fatto

```
visitatore ──HTTPS──> Caddy (80/443, certificato automatico)
                        ├─> /var/www/secretvolution        (sito statico, git pull ogni 5 min)
                        └─> /api/ia/ → server.mjs (127.0.0.1:8787): controlli, limiti, contenuti del sito
                                          └─> Ollama (127.0.0.1:11434): modello qwen3.5:4b
```

Protezioni in `server.mjs`:
- accetta richieste solo da `secretvolution.com` (controllo dell'origine);
- massimo 20 domande all'ora e 4 al minuto per indirizzo IP (contatori solo in memoria, cancellati dopo un'ora);
- domande fino a 800 caratteri, risposte fino a 350 token, al massimo 5 messaggi di storia;
- una risposta alla volta, al massimo 6 persone in coda: oltre, il visitatore riceve "riprova tra un minuto";
- Ollama e il servizio ascoltano solo in locale; dal firewall passano solo SSH, 80 e 443; `.git` e `server-ia/` non sono pubblici.

L'assistente risponde usando `llms-full.txt` e `assets/ia/conoscenza.txt` del sito. Se cambiano prezzi o servizi, aggiorna quei file.

## Installazione (una volta)

1. **Controlla il VPS**: lo script si ferma senza toccare niente se le porte 80/443 sono già usate da un altro programma (nginx, apache, un pannello). In quel caso serve una configurazione diversa.
2. **Installa**: apri il terminale del VPS (in hPanel c'è il "Terminale del browser") e incolla:
   ```
   curl -fsSL https://raw.githubusercontent.com/francescogas/secretvolution/main/server-ia/installa.sh | bash
   ```
   Ci vogliono 5-10 minuti (il modello pesa qualche GB). Alla fine lo script stampa l'IP del VPS.
3. **DNS**: dove gestisci secretvolution.com, sostituisci i record `A` di `@` (oggi puntano a GitHub Pages, 185.199.108-111.153) con l'IP del VPS, e fai puntare anche `www` allo stesso IP (record `A`, al posto del CNAME verso GitHub). Non toccare i record MX della posta.
4. **Controlla**: dopo qualche minuto apri `https://secretvolution.com` e prova la chat in home. `https://secretvolution.com/api/ia/salute` deve rispondere `{"ok":true,...}`.
5. Quando tutto funziona, puoi spegnere GitHub Pages dalle impostazioni della repo.

## Operazioni utili

- Stato: `systemctl status assistente-ia ollama caddy`
- Errori recenti: `journalctl -u assistente-ia -n 50`
- Cambiare modello (per esempio uno più veloce): `ollama pull qwen3.5:2b`, poi metti `MODELLO=qwen3.5:2b` in `/etc/assistente-ia.env` e `systemctl restart assistente-ia`
- Cambiare i limiti: modifica `/etc/assistente-ia.env` e riavvia come sopra
- Aggiornare il servizio dopo una modifica a `server.mjs`: rilancia lo script di installazione (il sito invece si aggiorna da solo)
- Aggiornare il sito subito, senza aspettare 5 minuti: `systemctl start aggiorna-sito`

## Prestazioni attese

Un KVM 4 non ha scheda grafica: il modello gira sui 4 processori. Le risposte arrivano parola per parola, la prima dopo qualche secondo, e una risposta completa può richiedere 20-40 secondi (stima, da misurare). Se è troppo lento: `qwen3.5:2b` è più veloce ma meno preciso; un KVM 8 o un server con GPU permettono modelli più grandi.
