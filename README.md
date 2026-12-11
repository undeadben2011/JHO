# JF mobil

Kleine Web-App fürs Handy: Jour-fixe-Themen einbringen, ansehen und mit „Kenntnis“, „Erledigt“ oder „Verworfen“ abschließen.
Sie arbeitet wie ein weiterer Rechner: eigene Dateien `jf-ios-ben.json` und `jfa-ios-ben.json` im Dropbox-Ordner „Projektmanagement“,
gelesen werden alle Dateien. Am Desktop erscheinen die Änderungen, sobald JerryHelper die Dateien neu einliest.

## Einrichten (einmal)

1. **Dropbox-App anlegen**: dropbox.com/developers/apps → „Create app“ → „Scoped access“ → „Full Dropbox“ → Name frei wählen.
   Reiter „Permissions“: `files.metadata.read`, `files.content.read`, `files.content.write` ankreuzen, „Submit“.
   Reiter „Settings“: bei „Redirect URIs“ die Adresse der Seite eintragen (steht in der App auf dem Einrichtungsbildschirm), „Add“.
   Den „App key“ notieren.
2. **Seite bereitstellen**: GitHub Pages für dieses Repo einschalten (Settings → Pages → Branch `main`, Ordner `/ (root)`).
3. **Auf dem iPhone**: Adresse in Safari öffnen, App key, Ordner (`/JerryHelper/Projektmanagement`) und Namen eintragen,
   „Mit Dropbox verbinden“, danach Teilen → „Zum Home-Bildschirm“.

Es gibt keine eigene Anmeldung: Wer das Handy mit Dropbox verbunden hat, sieht und ändert alle JF-Themen (auch das JF der Leitung).
Nur für den eigenen Gebrauch gedacht.
