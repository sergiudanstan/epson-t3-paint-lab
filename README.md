# Epson T3 SCARA · Horizontal Robotic Painting Lab

An interactive browser-based robotic painting learning lab replicating [FabKit Labs · Robotic Painting](https://fabkit.dev/labs/paint), re-engineered for an **Epson T3-B401S 4-axis SCARA robot** spraying downward (`-z`) onto a **horizontal vented metal part (`ET3-260`)** over an industrial downdraft grating table.

## Highlights

- **Photorealistic HD Reference Run (`assets/booth-hd.mp4` + `assets/booth-hd.jpg` + `assets/booth-hd.js`)**
  - 1920×1080 24 fps 12-second PBR studio render assembled from real **FabKit** 3D `.glb` components and catalog machines (`downdraft_table`, `filter_cassette`, `frl_unit`, `valve_manifold`, `valve_52`, `diaphragm_pump`, `pressure_tank`, `stack_light`, `work_light`, `spiral_duct`, `control_cabinet`) paired with a detailed parametric **Epson T3-B401S SCARA** robot and compact downward mini rotary bell atomizer.
  - Exact per-frame 2D camera-projected overlay showing the horizontal part outline, aim path, bell lip position, and target crosshair.
- **Interactive Live Model (`Your run · live Epson T3 model`)**
  - Analytic 2-link planar SCARA IK (`L1 = 225 mm`, `L2 = 175 mm`, `400 mm` reach, `150 mm` J3 vertical Z-quill stroke) with live joint telemetry (`J1`, `J2`, `Z`, `Stand-off`), orbiting camera, and preset views (`Three-quarter`, `Top-down part`, `Side · stand-off`).
- **Physics Models (`js/model/`)**
  - **`geometry.js`**: Horizontal part `ET3-260` (`280 × 200 × 16 mm`, flat at `z = 850 mm`, 6 mounting holes, 12 cooling vent slots), clamped cubic spline 3-pass serpentine XY raster, and Epson T3 SCARA IK.
  - **`spray.js`**: Ballistic ring-launch Monte Carlo expected-value kernel for downward (`-z`) horizontal spraying (`0.5 g T² + v_z T = standoff`, zero lateral gravity droop).
  - **`changeover.js`**: 1D radial-shell laminar transport colour changeover (grey → solvent → blue) across 7 pipe/valve zones.
  - **`delivery.js` & `health.js`**: Hagen-Poiseuille pressure drop / fixed-flow vs fixed-pressure delivery and shaping-air ring fault diagnostics.

## Run Locally

Double-click `Open demo.command` on macOS, or run:

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8765/`.

## Verify & Re-render

```bash
npm test            # Node.js physics, IK, changeover, and asset verification
npm run render:still # Re-render 1920x1080 hero poster assets/booth-hd.jpg
npm run render:video # Re-render full 12s 24fps HD video + booth-hd.js overlay
```
