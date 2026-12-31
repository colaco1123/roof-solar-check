# Will solar work on my roof?

Set your roof size, drag the water tanks, trees and taller buildings into place, and watch the shadows move through the day and year. You get the energy for each month, the savings and the payback. It runs in the browser with nothing to install and no account.

**[Open it](https://colaco1123.github.io/roof-solar-check/)**

![A roof plan with panels, a water tank and a building casting shadows](docs/screenshot.png)

An example roof in Pune, using NASA sunshine data.

## How it works

- Panels are fitted automatically. Rows on a flat roof are spaced to stay out of each other's shade around midday on the shortest day.
- For a typical day in each month, NASA POWER sunshine is split into direct and scattered light (Erbs, Collares-Pereira and Rabl).
- The page follows the Sun in half hour steps and traces five points on every panel against each object and the panels nearby. Shade costs a panel twice the area it covers.
- In India it fills in the PM Surya Ghar subsidy and starting prices. Elsewhere you enter your own.

## What it cannot do

- It is a first estimate, so get a site visit before paying for anything.
- The starting prices are rough. Replace them with your bill and a real quote.
- Trees count as solid, and hills are left out.
- If NASA cannot be reached, it says so and uses a rougher guess.

## Privacy

There is no server, no tracking and no cookies. Your drawing stays in your browser. Your location, rounded to half a degree, is sent to NASA to look up average sunshine.

## Run it yourself

There is no build step for the page itself (the WebAssembly file is committed, see below).

```bash
npm start   # serves the folder at http://localhost:8080
npm test    # needs Node 20 or later
```

The tests check the Sun against astronomy-engine, sunshine against textbook tables, and shading and layout against cases with known answers.

## The WebAssembly shading model

The slow part of the page is the shading model: every panel, every half hour of a typical day in each month, five points per panel traced against every object and every nearby panel. On a large roof that took hundreds of milliseconds in JavaScript, so the numbers could only update after you let go of an object.

`native/` holds a C++17 port of that loop (`simulate()` in `engine.js` and the ray tests it calls: ray against an oriented box, ray against a vertical cylinder for trees, ray against a neighbouring panel, and the sky dome sampling). The convex outline overlap test from the layout is ported and tested too, but the layout itself still runs in JavaScript because it is cheap next to the shading. It is compiled to freestanding WebAssembly with clang and wasm-ld, with no Emscripten and no libc. The page packs panels, obstacles and Sun directions into flat `Float64Array`s, copies them into the module's memory and gets 13 numbers back per panel. Before each pair of exact tests the C++ code drops neighbours and obstacles that a bounding sphere check shows cannot be reached from that panel in that Sun direction; the check has a 1 mm margin, so it never changes an answer, and a native test compares it with a brute force version bit for bit.

- `shade.wasm` (committed, about 9 KB) is loaded by `shade.js`. `engine.js` only switches `simulate()` over after the module agrees with the JavaScript model on a small shaded roof, and goes back to JavaScript if a call ever fails. If WebAssembly is missing or the file does not load, nothing changes. Add `?engine=js` to the address to force JavaScript.
- With the module active and a run under 50 ms, the page updates the energy figures while you drag an object instead of after you let go.
- The JavaScript model stays the reference. Results are expected to match within a relative difference of 1e-9 in every month (`TOLERANCE` in `engine.js`); the C++ code repeats the JavaScript arithmetic in the same order, and on the 14 test roofs the difference is 0.

Build and test it (needs clang 18 with the wasm32 target, wasm-ld and CMake):

```bash
npm run build:wasm                      # rebuilds shade.wasm, byte for byte the same with clang 18
cmake -S native -B build && cmake --build build && ctest --test-dir build   # native geometry and model tests
npm test                                # includes parity tests against shade.wasm
npm run bench                           # times one simulate() call both ways
```

`npm run bench` on Node 22 (Intel Xeon at 2.6 GHz, median of 21 calls after 5 warm-up calls, Pune sunshine, packing included):

| Roof | Panels | JavaScript | WebAssembly | Speed-up |
|---|---:|---:|---:|---:|
| starting roof, 10 x 8 m, 1 tank | 15 | 13.4 ms | 1.4 ms | 9.9x |
| 20 x 15 m, 2 tanks, tree, building | 75 | 143.7 ms | 9.9 ms | 14.6x |
| 30 x 20 m, 2 tanks, 2 trees, building | 169 | 418.6 ms | 24.1 ms | 17.4x |
| 40 x 30 m sloped, 3 tanks, 2 trees, building | 409 | 1073.1 ms | 68.8 ms | 15.6x |

Part of the gain is the culling described above and part is the tighter loop without per point allocations. Browser timings will differ from Node's.

## Related tools

- [What was that light in the sky?](https://github.com/colaco1123/sky-light-finder)
- [Is my machine wearing out?](https://github.com/colaco1123/machine-sound-check)
- [Which cable is the slow one?](https://github.com/colaco1123/slow-cable-finder)

## Credits

City list from [city-timezones](https://github.com/kevinroberts/city-timezones) (MIT), [astronomy-engine](https://github.com/cosinekitty/astronomy) (MIT) for the tests, [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/) by the Braille Institute (OFL). Sunshine data from the NASA Langley Research Center POWER Project.

MIT licence. Built by Shay Colaco.
