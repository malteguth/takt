# Takt

Einfache Trainings-App als Homescreen-Web-App. Stand: Pausentimer mit Push-Mitteilung.

- `docs/`: die App, ohne Build-Schritt, ausgeliefert über GitHub Pages. Nach Änderungen `CACHE` in `docs/sw.js` und die Version in `docs/index.html` hochzählen.
- `supabase/migrations/`: Datenbank. Jede Tabelle ist per Row Level Security auf das eigene Konto beschränkt.
- `supabase/functions/push`: schickt die Mitteilung, aufgerufen von `pg_cron` in der Datenbank.
- `supabase/functions/setup`: legt mit einem Einmal-Code das einzige Konto an.

Geheime Schlüssel und persönliche Angaben liegen nur in der Datenbank, nie in diesem Repository.
