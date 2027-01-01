# Takt

Einfache Trainings-App als Homescreen-Web-App. Vorlagen, Satztabelle, Pausentimer mit Push-Mitteilung, Verlauf je Gerät und Gym, Körpergewicht, Läufe, Notizen.

- `docs/`: die App, ohne Build-Schritt, ausgeliefert über GitHub Pages. Nach Änderungen `CACHE` in `docs/sw.js` und `VERSION` in `docs/config.js` hochzählen.
- `supabase/migrations/`: Datenbank. Jede Tabelle ist per Row Level Security auf das eigene Konto beschränkt.
- `supabase/functions/push`: schickt die Mitteilung, aufgerufen von `pg_cron` in der Datenbank.
- `supabase/functions/setup`: legt mit einem Einmal-Code das einzige Konto an.

- `test/app.test.cjs`: spielt die App im Browser gegen ein nachgebautes Supabase durch.

Aufbau der App: `store.js` (lokaler Speicher und Abgleich), `logic.js` (Rechenregeln), `workout.js` (laufendes Training), `views.js` (übrige Ansichten), `timer.js`, `push.js`, `ui.js`, `sound.js` (Töne, live erzeugt; mischt sich unter laufende Musik).

Geheime Schlüssel und persönliche Angaben liegen nur in der Datenbank, nie in diesem Repository.
