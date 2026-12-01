<div align="center">

# Vom Prompt zum Produkt

*Wie KI die Softwareentwicklung neu schreibt*

Benjamin Mayr

<br>

<img src="shot.png" alt="Die Eröffnungsfolie: eine isometrische 3D-Skyline von Frankfurt bei Nacht, links der Titel „Vom Prompt zum Produkt – Wie KI die Softwareentwicklung neu schreibt“." width="100%">

**Keynote bei Main Software 50 DACH 2026** · Frankfurt am Main

### [▶ Deck im Browser ansehen](https://mayrbenjamin92.github.io/main-50-keynote/dist/index.html) · [PDF herunterladen](Vom-Prompt-zum-Produkt.pdf)

<sub>Im Browser: rund 55 MB, das Laden dauert einen Moment · Pfeiltasten zum Blättern, `F` für Vollbild
<br>
PDF: jeder Animationsschritt als eigene Seite (47 Seiten, 14 MB)</sub>

</div>

---

Das Foliendeck der Keynote, so wie sie auf der Bühne lief. Es ist kein PowerPoint, sondern
eine kleine React-App, gebaut mit Claude Code: Hinter allen Folien steht dieselbe 3D-Stadt
(three.js), und auf der Baustelle wächst mit jedem Bereich des Talks ein Hochhaus.

## Offline ansehen oder selbst bauen

Das fertige Deck liegt im Repo als [`dist/index.html`](dist/index.html). Herunterladen und
im Browser öffnen (am besten Chrome) genügt: Die Datei ist eigenständig und braucht weder
Server noch Netzwerk.

Selbst bauen geht mit [Node.js](https://nodejs.org/) 20.19 oder neuer:

```
npm install
npm run build
```

- **Weiter / zurück:** Pfeiltasten
- **Vollbild:** `F`
- **Auf einer bestimmten Folie starten:** die Nummer als Hash anhängen, z. B.
  `dist/index.html#13`

Zum Durchklicken mit Live-Reload: `npm run dev`, dann http://localhost:5173.

## Aufbau

- `Vom-Prompt-zum-Produkt.pdf`: das Deck als PDF, eine Seite pro Schritt
- `slides/`: eine HTML-Datei pro Folie, sortiert nach der Nummer im Dateinamen; Bilder
  und Videos in `slides/shots/`
- `src/`: das Deck (Navigation, Folienrahmen) und die 3D-Stadt
  (`src/components/skyline/`)
- `plugins/`: der Vite-Schritt, der die Folien einliest und alles in eine Datei packt
