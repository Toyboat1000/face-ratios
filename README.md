# Facet

A face scan that runs entirely in your browser: 30 measurements, your face shape and haircuts you can try on your own photo.

- No server, no AI/LLM, no uploads. Landmarks come from Google MediaPipe Face Landmarker (Apache 2.0),
  bundled in `vendor/` and running in WebAssembly. The Content-Security-Policy blocks every outside connection.
- Haircut try-on: MediaPipe's hair segmenter finds the hair, `hair.js` paints it out and draws new strands with WebGL on a head
  fitted to the face. Cuts and colours are defined in `styles.js`.
- Phone layout below 860px wide, side-by-side computer layout above it.
- Installable: add it to your home screen and it works offline.

`app.js` screens and flow, `camera.js` live coaching and auto-capture, `draw.js` canvas layers,
`engine.js` model loading, `analysis.js` measurements, `haircut.js` advice rules.

Run locally: `python serve.py`, then open http://localhost:8765.
