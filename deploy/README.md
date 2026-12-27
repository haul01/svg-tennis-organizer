# Pi-Deployment

Self-hosted Setup auf einem Raspberry Pi (4B, 8 GB RAM, SSD). Stack:

- `postgres:16-alpine` — Daten + Identity-Tabellen
- `tennisclub-api` — ASP.NET Core 10, Migrations + Seed laufen beim Start
- `caddy:2-alpine` — Reverse Proxy + statisches Angular-Bundle, hört auf `127.0.0.1:8080` (Port 8080 weil Pi-Hole o.ä. typisch schon auf 80 läuft)

TLS macht der Cloudflare Tunnel davor (oder ein anderer Proxy deiner Wahl) — Caddy selbst hat hier kein TLS.

## Erst-Setup auf der Pi

Voraussetzungen:
- Docker + Docker Compose v2 (`curl -fsSL https://get.docker.com | sh`)
- Node.js 22+ und npm (`sudo apt install nodejs npm` oder via nvm)
- Git

```bash
sudo mkdir -p /opt/tennisclub
sudo chown $USER /opt/tennisclub
git clone https://github.com/haul01/svg-tennis-organizer.git /opt/tennisclub
cd /opt/tennisclub/deploy

cp .env.example .env
$EDITOR .env   # alle change_me-Werte ersetzen

./update.sh
```

`update.sh` zieht git → baut Frontend und API-Image → bringt den Stack hoch → wartet, bis die API antwortet. Erste Migration + Seed laufen automatisch beim API-Container-Start.

Das Startkonto (`ADMIN_EMAIL`) legt die API nur an, solange es keinen aktiven Admin gibt.

## Updates

```bash
ssh pi@<host> /opt/tennisclub/deploy/update.sh
```

- Läuft die Datenbank, macht das Skript zuerst ein Backup.
- Schlägt ein Build fehl, läuft die bisherige Version unverändert weiter.
- Startet die neue API nicht, endet das Skript mit `FAILED`, dem Log der API und dem Befehl für den Weg zurück.

Downtime wenige Sekunden, während der API-Container neu startet. Migrations werden idempotent angewandt. Die Dateien der vorigen Frontend-Version bleiben bis zum nächsten Update liegen, damit offene Tabs weiter funktionieren.

## Logs

```bash
cd /opt/tennisclub/deploy
docker compose logs --tail 100 api     # oder caddy, postgres
```

Pro Container bleiben höchstens 30 MB erhalten, ältere Einträge fallen weg. Caddy protokolliert Adressen ohne den Teil nach dem `?` und ohne Kopfzeilen, damit weder Passwort-Links noch IP-Adressen von Besuchern im Log stehen. Die API nennt bei Mails die Empfängeradresse; ohne `SMTP_HOST` steht die ganze Mail im Log, auch ein Passwort-Link.

## Mail-Versand (Brevo)

Solange `SMTP_HOST` in `deploy/.env` leer ist, schreibt die API jeden
Mail-Versand nur in den Container-Log (`LoggingEmailSender`). Für echten
Versand brauchst du einen SMTP-Relay — wir empfehlen Brevo (300
Mails/Tag gratis, EU-gehostet, GDPR-konform).

### 1. Brevo-Account + Domain verifizieren

1. Account anlegen auf https://www.brevo.com (kostenlos)
2. **Senders, Domains & Dedicated IPs → Domains → Add a domain**: deine
   Vereinsdomain eintragen (`tennisverein.at`)
3. Brevo zeigt drei DNS-Einträge:
   - `brevo-code._domainkey.<domain>` (DKIM, CNAME)
   - SPF-TXT — `v=spf1 include:spf.brevo.com ~all`
   - DMARC-TXT — `v=DMARC1; p=none; rua=mailto:dmarc@<domain>` (Start)
4. DNS-Einträge bei deinem Provider setzen, in Brevo auf **Verify**
   warten (kann 5 min bis 1 h dauern)
5. **Settings → SMTP & API → SMTP**: SMTP-Login + Master-Key generieren.
   Beides notieren — wir tragen es gleich in `.env` ein.

### 2. `.env` auf der Pi befüllen

```ini
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USERNAME=<brevo-smtp-login>
SMTP_PASSWORD=<brevo-master-key>
SMTP_FROM_NAME=TennisClub
SMTP_FROM_ADDRESS=reservierung@tennisverein.at
MEMBERSHIP_NOTIFICATION_EMAIL=vorstand@tennisverein.at
```

Die `FROM_ADDRESS` muss zur in Brevo verifizierten Domain gehören —
sonst lehnt der Relay die Mail ab (`550 5.7.1`).

`MEMBERSHIP_NOTIFICATION_EMAIL` ist das Postfach, an das die
Beitrittserklärungen gehen. Sie werden nirgends sonst gespeichert, also muss
es jemand lesen. Bleibt der Wert leer, gehen sie an `SMTP_FROM_ADDRESS`;
Brevo stellt dafür kein Postfach bereit.

### 3. Stack neu starten

```bash
ssh pi@<host> /opt/tennisclub/deploy/update.sh
```

Die API erkennt `SMTP_HOST` und schaltet automatisch von
`LoggingEmailSender` auf `SmtpEmailSender` um.

### 4. Smoke-Test

Admin-Token besorgen (aus Browser nach Login: `localStorage.getItem('tc.accessToken')`)
und dann:

```bash
curl -X POST https://tennis.deinedomain.at/api/admin/diag/test-email \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"to": "selbsttest@dein-postfach.at"}'
```

- `204 No Content` → Versand hat funktioniert, Inbox prüfen (auch Spam!)
- `400` mit `SMTP-Versand fehlgeschlagen: ...` → SMTP-Fehler steht im
  Response-Body. Häufige Ursachen: falsches Passwort, FROM-Adresse
  nicht in Brevo verifiziert, Port 587 von der Pi-IP nicht erreichbar.

Erstmail an verschiedene Provider testen (Gmail, GMX, Outlook,
selbst-gehostet), Spam-Ordner checken, Deliverability bewerten.

## Cloudflare Tunnel (TLS + Public Access)

Tunnel-Daemon installieren und mit dem Token aus dem Cloudflare-Zero-Trust-Dashboard registrieren:

```bash
sudo apt install cloudflared
sudo cloudflared service install <token-aus-cf-dashboard>
```

Im Cloudflare Zero Trust Dashboard → Networks → Tunnels → deinen Tunnel → "Public Hostname" anlegen:
- Hostname: `tennis.deinedomain.at`
- Service: `http://localhost:8080`

Quick-Test ohne eigene Domain:
```bash
cloudflared tunnel --url http://localhost:8080
```
Liefert eine `*.trycloudflare.com`-URL die bis zum Beenden gilt.

## Backups

```bash
cd /opt/tennisclub/deploy
./backup.sh
```

Das Skript speichert die Datenbank unter `deploy/backups/` und löscht Backups, die älter als 30 Tage sind. Klappt etwas nicht, endet es mit einem Fehler und hinterlässt keine halbe Datei.

Jede Nacht um 3 Uhr (`crontab -e`, nachdem das Skript einmal von Hand gelaufen ist):

```cron
0 3 * * * /opt/tennisclub/deploy/backup.sh >> /opt/tennisclub/deploy/backups/backup.log 2>&1
```

Die Backups liegen auf derselben SSD wie die Datenbank. Gegen einen Defekt hilft nur eine Kopie auf einem anderen Gerät:

```bash
scp 'pi@<host>:/opt/tennisclub/deploy/backups/*.sql.gz' .
```

Einmal getrennt sichern: `deploy/.env` (Passwörter und Schlüssel, nicht im Backup enthalten).

Weitere Daten auf dem Pi:
- `deploy/data/postgres/` — DB-Daten
- `deploy/data/dataprotection-keys/` — Reset-Token-Keys (verlierst du das, sind alle ausstehenden Reset-Links ungültig)
- `deploy/data/caddy*/` — Caddy-Cache

## Backup einspielen

```bash
cd /opt/tennisclub/deploy
./restore.sh backups/<datei>.sql.gz
```

Das Skript lädt das Backup zuerst in eine eigene Datenbank und tauscht sie erst aus, wenn alles geklappt hat. Alles, was nach dem Backup eingetragen wurde, fehlt danach. Die ersetzten Daten bleiben bis zum nächsten Einspielen als `tennisclub_before_restore` erhalten. Backups älterer Versionen funktionieren auch: Die API holt fehlende Migrations beim Start nach.

**Auf einem neuen Pi:** zuerst das Erst-Setup oben, am besten mit der gesicherten `.env`, dann `./restore.sh`.

## Rollback

```bash
cd /opt/tennisclub/deploy
git log --oneline | head
./update.sh <commit>
```

Zurück zur neuesten Version:

```bash
git checkout main && ./update.sh
```

Der Rollback ändert nur den Code. Hat das Update die Datenbank so umgebaut, dass die alte Version damit nicht mehr läuft, spiel zusätzlich das Backup ein, das `update.sh` davor gemacht hat.
