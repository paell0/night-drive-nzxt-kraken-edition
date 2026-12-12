# Contributing to Night Drive

Forks, fixes, translations, tests and new scenery are welcome. Read the [PolyForm Noncommercial License 1.0.0](LICENSE) before forking. By submitting a pull request, you agree to make your contribution available under the same license. Include only work you have permission to contribute. Keep copyright and required notices with redistributed copies.

1. Fork the repository and create a branch from `main`.
2. Run `npm test` with Node.js 22 or newer. For UI changes, follow the browser test instructions in the [README](README.md#development).
3. Test the screen at 640 × 640. Check the preview and demo with simulated sensors. For translations, update all relevant entries in `docs/strings.js` and check label lengths.
4. Open a pull request describing what changed and how you tested it. Screenshots are welcome. Remove personal URLs, locations, listening history, local settings, logs and compiled helpers.

## Contribuir en español

Puedes crear un fork, modificar el proyecto para fines no comerciales y proponer mejoras mediante una PR. Al enviar cambios, aceptas ofrecer tu aportación bajo la [misma licencia](LICENSE). Incluye únicamente material que tengas permiso para aportar.

Crea una rama desde `main`, ejecuta `npm test` y explica en la PR qué cambiaste y cómo lo probaste. Para cambios visuales, comprueba el panel, la demo y la pantalla de 640 × 640. Evita incluir datos personales, URL de configuración, registros o ejecutables.
