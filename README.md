# Facet

A face scan that runs entirely in your browser: 30 measurements, your face shape and a haircut to ask for.

- No server, no AI/LLM, no uploads. Landmarks come from Google MediaPipe Face Landmarker (Apache 2.0),
  bundled in `vendor/` and running in WebAssembly. The Content-Security-Policy blocks every outside connection.
- Installable: add it to your home screen and it works offline.

`app.js` screens and flow, `camera.js` live coaching and auto-capture, `draw.js` canvas layers,
`engine.js` model loading, `analysis.js` measurements, `haircut.js` advice rules.

Run locally: `python serve.py`, then open http://localhost:8765.
