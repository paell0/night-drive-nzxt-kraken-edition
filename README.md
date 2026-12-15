# Night Drive · NZXT Kraken Edition

[![Night Drive 3D Hardware Showcase — click to watch the full 60 FPS video](showcase.webp)](https://paell0.github.io/night-drive-nzxt-kraken-edition/showcase.mp4)

[Watch full 60 FPS video](https://paell0.github.io/night-drive-nzxt-kraken-edition/showcase.mp4)  ·  [Try the interactive demo](https://paell0.github.io/night-drive-nzxt-kraken-edition/demo.html?lang=en)  ·  [Configure your Kraken](https://paell0.github.io/night-drive-nzxt-kraken-edition/)  ·  [Español](README.es.md)  ·  [Download Windows ZIP](https://github.com/paell0/night-drive-nzxt-kraken-edition/releases/latest)

Turn a circular NZXT Kraken Elite display into a synthwave road trip. A minute of driving equals a kilometre. Watch the skyline rise, cross a suspension bridge, or catch the lighthouse on a rainy coast. The display keeps CPU, GPU and coolant temperatures in view.

The coast alternates between a [beach at sunset](https://paell0.github.io/night-drive-nzxt-kraken-edition/demo.html?lang=en&coast=beach) and a [neon boardwalk](https://paell0.github.io/night-drive-nzxt-kraken-edition/demo.html?lang=en&coast=boardwalk). Both are part of the same stretch of road.

Enjoying Night Drive? Help fuel the next update! 💜

[![Buy me a coffee](https://img.shields.io/badge/☕%20Buy%20me%20a%20coffee-36254E?style=for-the-badge)](https://buymeacoffee.com/paell0)

## Compatibility

- **Kraken Elite** (640 × 640 circular display). We tested Night Drive on this model.
- **Kraken Z and Kraken**. Night Drive should work on both series because [NZXT lists them as supporting Web Integrations](https://developer.nzxt.com/docs/faq/). We haven't tested Night Drive on either series yet.

## Use it now with just NZXT CAM

Select **Web Integration** for your Kraken display in NZXT CAM and paste this address. No ZIP, Node.js or background service is needed.

```text
https://paell0.github.io/night-drive-nzxt-kraken-edition/
```

Open settings in CAM to choose a language, color, city and car. **Save settings** updates the display in the same CAM session. You can also [open the web panel](https://paell0.github.io/night-drive-nzxt-kraken-edition/) and choose **Open in CAM**. Use the optional Windows edition for Spotify and system audio.

![The Night Drive settings panel with a simulated circular display](panel.png)

## Choose an edition

| | Windows | Web |
|---|---|---|
| Animated road, weather, clock and NZXT CAM sensors | Yes | Yes |
| Garage | Seven cars unlocked by distance | All seven available |
| Progress | Local file | Browser storage when available |
| Spotify artwork and track progress | Windows media session | — |
| Optional audio-reactive lighting and animated artwork | Yes | — |
| Lock screen, idle detection and shutdown animation | Yes | — |

The settings preview simulates hardware readings and shows current Open-Meteo conditions when you select a city. The interactive demo simulates both weather and sensors. The actual display waits for NZXT CAM telemetry and shows dashes when data is missing.

## Windows quick start

1. Install NZXT CAM and [Node.js 22 or later](https://nodejs.org/). Use 64-bit Windows 10 or 11 with Windows PowerShell and .NET Framework 4.x.
2. Extract the ZIP to a writable folder and double-click **Start.cmd**. The first run compiles the two small C# helpers from source. No npm dependencies are required.
3. At [the local settings panel](http://127.0.0.1:8766/), choose your language, color, sensors, scenery and event frequency. Select **Save settings**.
4. Choose **Open in CAM**. If the link handler is unavailable, choose **Copy CAM URL** and paste it into Web Integration in CAM. Use `http://127.0.0.1:8766/display.html` for the LCD. The root address opens the controls.
5. Play music in the Spotify desktop app. Windows must expose the Spotify media session. The cover and title depend on the metadata Spotify provides.

Run **Start.cmd** before CAM on future boots, or run `Start.cmd -AtLogin` once from a terminal to create a per-user startup shortcut. Remove it with `Start.cmd -RemoveLogin`. **Stop.cmd** stops the local supervisor and its services. Before deleting the folder, remove the shortcut and stop the app. For updates, keep `settings.json`, `journey.json` and `first-use.txt` in your installation folder.

## Web edition

Serve the contents of [docs](docs) from a static HTTPS host. A GitHub Pages deployment can use the main branch and the /docs directory. No build step is required. For local testing, run `python -m http.server 8000 --bind 127.0.0.1 --directory docs` and visit [the web panel](http://127.0.0.1:8000/).

If you customize the display in a separate web browser, choose **Copy CAM URL** and paste the personalized address into CAM after each change. The web edition stores a profile in the URL fragment so CAM can use settings from a different browser. **Keep the generated URL private.** It contains the settings, including any chosen city coordinates and birthday. Share the plain panel URL instead. The Windows edition uses a fixed local URL and refreshes the LCD after saving.

## Customize the drive

- The panel follows the system language or uses English, Spanish, French, German, Italian, Portuguese, Dutch, Polish, Russian or Simplified Chinese.
- Select the landscapes to include. The selector under the preview jumps between them without advancing your actual journey. Seasonal events and random events have separate controls.
- Choose a frame cap between 15 and 60 FPS. The display lowers the cap while gaming or parked. Fixed overlays drift slowly by up to two pixels.
- The city and birthday fields are optional. Only the month and day of a birthday are used. Editing settings updates the web panel URL. Reopen it to restore your choices. Use **Copy CAM URL** for the display.

## Privacy and credits

The Windows service binds to loopback on port 8766. Local programs may access its display data. Do not expose the port to the internet. No project analytics, Spotify login or API keys are required.

- The Windows helper reads Spotify metadata, lock state and idle time locally. The optional spectrum helper analyses **system playback** in memory and sends twelve levels to the local display. It does not record a file or use the microphone.
- Animated covers are off by default. Enabling them sends artist, album and track searches to Apple and may load media from its CDN. Availability varies.
- Searching for a city sends the search text to [Open-Meteo](https://open-meteo.com/) using GeoNames data. Once selected, the screen requests weather, sunrise/sunset and timezone for the rounded coordinates. If no city is selected, [GeoJS](https://www.geojs.io/docs/v1/endpoints/geo/) estimates the city and timezone from your public IP by default. You can turn this off under Local weather. The estimate stays in memory/session storage for up to six hours.
- Selected bright star positions come from Hipparcos via [D3-Celestial](https://github.com/ofrohn/d3-celestial). The sky combines these stars with decorative points.
- The [NZXT CAM integration](https://developer.nzxt.com/docs/development/) is a community project. NZXT, Spotify, Apple and the vehicle brands are independent of this project. Third-party marks, album art and external data remain subject to their respective terms.

## License and contributions

Copyright © 2026 paell0. Night Drive is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). You can use, modify, fork and redistribute the project for permitted noncommercial purposes. Keep the license or its URL and all required notices with copies. Selling Night Drive, bundling it into paid products or offering it as a paid service is outside this permission.

[Pull requests are welcome](CONTRIBUTING.md). Please submit changes under the same license.

## Development

Run `npm test` with Node.js 22+. For browser tests, install Playwright locally with `npm install --no-save playwright`, run `npx playwright install chromium`, then `npm run smoke`. The browser tests use temporary settings, simulated telemetry and mocked weather. They do not start the Windows media helpers or change CAM. To run the local service in the foreground after compiling the helpers, use `npm start`.
