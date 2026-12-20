# FaceRatios

Facial proportion analysis that runs entirely in your browser: facial thirds, canthal tilt, eye spacing,
FWHR, jaw and cheek reads, a proportion score and a haircut/grooming plan.

- No server, no AI/LLM, no uploads. Face landmarks come from Google MediaPipe Face Landmarker (Apache 2.0),
  bundled in `vendor/` and running in WebAssembly.
- The page's Content-Security-Policy blocks every outside connection.

Run locally: `python serve.py`, then open http://localhost:8765.
