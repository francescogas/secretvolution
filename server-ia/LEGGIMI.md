# Assistente IA sul server di SecretVolution

La chat nel box della home manda le domande a `https://ia.secretvolution.com`, un server di SecretVolution con un modello open source (Qwen3.5 4B) che gira con [Ollama](https://ollama.com). Nessuna API di terzi: le domande non vanno a ChatGPT, Claude o altri, e il testo non viene salvato.

Se il server è spento o non raggiungibile, il box passa da solo alle risposte guidate: il sito non si rompe.

## Come è fatto

```
visitatore ──HTTPS──> Caddy (porta 443, certificato automatico)
                        └─> server.mjs (127.0.0.1:8787): controlli, limiti, contenuti del sito
                              └─> Ollama (127.0.0.1:11434): modello qwen3.5:4b
```

Protezioni in `server.mjs`:
- accetta richieste solo da `secretvolution.com` (CORS e controllo dell'origine);
- massimo 20 domande all'ora e 4 al minuto per indirizzo IP (contatori solo in memoria, cancellati dopo un'ora);
- domande fino a 800 caratteri, risposte fino a 350 token, al massimo 5 messaggi di storia;
- una risposta alla volta, al massimo 6 persone in coda: oltre, il visitatore riceve "riprova tra un minuto";
- Ollama e il servizio ascoltano solo in locale; dal firewall passano solo SSH, 80 e 443.

I contenuti che l'assistente usa per rispondere vengono letti ogni ora da `https://secretvolution.com/llms-full.txt` e `https://secretvolution.com/assets/ia/conoscenza.txt`. Se cambiano prezzi o servizi, aggiorna quei file sul sito: il server li riprende da solo.

## Installazione (una volta)

1. **Compra il VPS** Hostinger KVM 4 con **Ubuntu 24.04** e un **data center nell'Unione Europea**.
2. **DNS**: aggiungi un record `A` con nome `ia` che punta all'indirizzo IP del VPS (dove gestisci il dominio secretvolution.com).
3. **Installa**: apri il terminale del VPS (in hPanel c'è il "Terminale del browser") e incolla:
   ```
   curl -fsSL https://raw.githubusercontent.com/francescogas/secretvolution/main/server-ia/installa.sh | bash
   ```
   Ci vogliono 5-10 minuti (il modello pesa qualche GB).
4. **Controlla**: apri `https://ia.secretvolution.com/salute`. Deve comparire `{"ok":true,...}`. Poi prova la chat in home.

## Operazioni utili

- Stato: `systemctl status assistente-ia ollama caddy`
- Errori recenti: `journalctl -u assistente-ia -n 50`
- Cambiare modello (per esempio uno più veloce): `ollama pull qwen3.5:2b`, poi metti `MODELLO=qwen3.5:2b` in `/etc/assistente-ia.env` e `systemctl restart assistente-ia`
- Cambiare i limiti: modifica `/etc/assistente-ia.env` e riavvia come sopra
- Aggiornare il servizio dopo una modifica a `server.mjs`: rilancia lo script di installazione

## Prestazioni attese

Un KVM 4 non ha scheda grafica: il modello gira sui 4 processori. Le risposte arrivano parola per parola, la prima dopo qualche secondo, e una risposta completa può richiedere 20-40 secondi (stima, da misurare). Se è troppo lento: `qwen3.5:2b` è più veloce ma meno preciso; un KVM 8 o un server con GPU permettono modelli più grandi.
