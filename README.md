# RingCut 2D

Interactive 2D CNC ring-cutting diagram, 5-axis kinematics visualizer, and 3D gold ring renderer for horizontal fly-cutting spindles with V-shape tools.

## Features

- **Synchronized 5-Axis + Y-Axis Kinematics**: B-axis rotation, horizontal cutting spindle RPM & cutting radius, vertical Z cut depth, V-tool included angle, X-axis travel (including negative and edge-overtravel values), Y-axis lateral offset, A-axis head tilt, and dual-cycle C-axis sweeps (Cycle 1 + Cycle 2).
- **2D Unrolled Surface Line Diagram**: Full 360° overview strip + true 1:1 magnified detail view with pan/zoom, crosshair probe, playback scrubbing, and SVG export.
- **3D Gold Ring Render**: Interactive WebGL gold ring preview with high-resolution analytical V-facet normals, multiple gold alloys, studio backdrops, camera presets, and high-resolution JPG download.
- **Parameter Persistence & Data Export**: Save and reload custom machining setups as JSON, inspect per-cut kinematics in a searchable table, and export CSV schedules.

## Local Development

```bash
npm install
npm run dev
```

Run type-checking and a production build:

```bash
npm run lint
npm run build
```

## Publishing to GitHub Pages

This repository includes pre-configured GitHub Actions workflows in `.github/workflows/`:

- `deploy.yml` — Runs TypeScript checks, builds the Vite production bundle with the repository's automatic base path, and deploys `dist/` to GitHub Pages on pushes to `main` (or `master`) and via manual **Run workflow**.
- `ci.yml` — Runs `npm run lint` and `npm run build` on pull requests.

### Setup Steps

1. Create a new repository on GitHub and push this codebase to `main`:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: RingCut 2D"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
2. In your GitHub repository, open **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. The **Build and Deploy to GitHub Pages** workflow will run automatically and publish your live URL at `https://<your-username>.github.io/<your-repo>/`.
