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

There is no build step.

```bash
npm start   # serves the folder at http://localhost:8080
npm test    # needs Node 20 or later
```

The tests check the Sun against astronomy-engine, sunshine against textbook tables, and shading and layout against cases with known answers.

## Related tools

- [What was that light in the sky?](https://github.com/colaco1123/sky-light-finder)
- [Is my machine wearing out?](https://github.com/colaco1123/machine-sound-check)
- [Which cable is the slow one?](https://github.com/colaco1123/slow-cable-finder)

## Credits

City list from [city-timezones](https://github.com/kevinroberts/city-timezones) (MIT), [astronomy-engine](https://github.com/cosinekitty/astronomy) (MIT) for the tests, [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/) by the Braille Institute (OFL). Sunshine data from the NASA Langley Research Center POWER Project.

MIT licence. Built by Shay Colaco.
