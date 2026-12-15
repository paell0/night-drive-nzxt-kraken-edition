# Night Drive · NZXT Kraken Edition

[![Night Drive 3D Hardware Showcase — haz clic para ver el vídeo completo a 60 FPS](showcase.webp)](https://paell0.github.io/night-drive-nzxt-kraken-edition/showcase.mp4)

[Ver vídeo completo (60 FPS)](https://paell0.github.io/night-drive-nzxt-kraken-edition/showcase.mp4) · [Probar la demo](https://paell0.github.io/night-drive-nzxt-kraken-edition/demo.html?lang=es) · [Configurar mi Kraken](https://paell0.github.io/night-drive-nzxt-kraken-edition/) · [Descargar ZIP (Windows)](https://github.com/paell0/night-drive-nzxt-kraken-edition/releases/latest) · [English](README.md)

Una autopista animada para la pantalla circular de la Kraken Elite de 640 × 640. Cada minuto de conducción suma un kilómetro. Puedes recorrer la ciudad, la costa, la sierra y el túnel mientras ves las temperaturas de CPU, GPU y líquido.

Dentro de Costa, la carretera alterna entre la [playa](https://paell0.github.io/night-drive-nzxt-kraken-edition/demo.html?lang=es&coast=beach) y el [paseo marítimo](https://paell0.github.io/night-drive-nzxt-kraken-edition/demo.html?lang=es&coast=boardwalk). Puedes probar ambos en la demo.

¿Te gusta Night Drive? Ayúdame a preparar la próxima actualización. 💜

[![Invítame a un café](https://img.shields.io/badge/☕%20Inv%C3%ADtame%20a%20un%20caf%C3%A9-36254E?style=for-the-badge)](https://buymeacoffee.com/paell0)

## Compatibilidad

- **Kraken Elite** (pantalla circular de 640 × 640). Hemos probado Night Drive en este modelo.
- **Kraken Z y Kraken**. Night Drive debería funcionar en ambas series porque [NZXT confirma que admiten integraciones web](https://developer.nzxt.com/docs/faq/). Aún no hemos probado Night Drive en ellas.

## Usar solo con NZXT CAM

En la pantalla de tu Kraken, selecciona **Integración web** y pega esta dirección. No necesitas descargar el ZIP, instalar Node.js ni ejecutar un servicio local.

```text
https://paell0.github.io/night-drive-nzxt-kraken-edition/
```

Abre la configuración desde CAM para elegir idioma, color, ciudad y coche. **Guardar ajustes** actualiza la pantalla en la misma sesión de CAM. También puedes abrir [el configurador web](https://paell0.github.io/night-drive-nzxt-kraken-edition/) y pulsar **Abrir en CAM**.

## Instalación opcional en Windows para Spotify y audio

1. Instala NZXT CAM y [Node.js 22 o superior](https://nodejs.org/). Necesitas Windows 10 u 11 de 64 bits, Windows PowerShell y .NET Framework 4.x.
2. Descomprime el ZIP en una carpeta con permisos de escritura. Abre **Start.cmd**. Los dos auxiliares de Windows se compilan en tu equipo.
3. En el [panel local](http://127.0.0.1:8766/) elige idioma, color, sensores, escenarios, eventos y límite de FPS. Pulsa **Guardar ajustes**.
4. Pulsa **Abrir en CAM**. Si no se abre, utiliza **Copiar URL para CAM** y pega `http://127.0.0.1:8766/display.html` en la integración web de CAM.
5. Reproduce una canción con Spotify para Windows. Puedes elegir entre la autopista musical y la vista de carátula. La información disponible depende de la sesión multimedia de Windows.

La vista previa simula los sensores y muestra el tiempo de Open-Meteo al elegir una ciudad. La demo interactiva simula tanto el tiempo como los sensores. La pantalla real muestra guiones si CAM deja de enviar lecturas. El garaje desbloquea siete coches por kilometraje.

Puedes abrir **Start.cmd** en cada sesión o ejecutar `Start.cmd -AtLogin` una vez desde la terminal para arrancar junto con Windows. Para quitar el inicio automático, ejecuta `Start.cmd -RemoveLogin`. **Stop.cmd** detiene el servicio local. Para actualizar, conserva los archivos `settings.json`, `journey.json` y `first-use.txt`.

## Edición web

Publica la carpeta [docs](docs) en un alojamiento estático HTTPS. También puedes probarla desde la raíz del proyecto con `python -m http.server 8000 --bind 127.0.0.1 --directory docs` y abrir [el panel web](http://127.0.0.1:8000/).

Los siete coches están disponibles desde el principio. La versión web conserva el progreso en el almacenamiento del navegador cuando está disponible. Las funciones de Spotify, audio del sistema, bloqueo y apagado requieren la edición de Windows. Si haces los cambios desde un navegador externo, pulsa **Copiar URL para CAM** y pega la dirección personalizada en CAM tras cada cambio.

**No compartas tu URL personalizada.** Contiene los ajustes y, si los has indicado, las coordenadas de la ciudad y el día y mes de tu cumpleaños. Comparte la dirección del panel o de la demo.

## Privacidad

El servicio de Windows escucha únicamente en el equipo local, en el puerto 8766. Otros programas del equipo pueden consultar sus datos. No publiques ese puerto en Internet.

- Al editar los ajustes, la URL del panel web conserva la ciudad elegida y el día y mes del cumpleaños. Para la pantalla usa **Copiar URL para CAM**.
- Si no eliges ciudad, la pantalla y el configurador consultan por defecto a [GeoJS](https://www.geojs.io/docs/v1/endpoints/geo/) para estimar ciudad y zona horaria a partir de tu IP pública. Puedes desactivarlo en Clima local. La estimación queda en caché hasta seis horas.
- La ciudad es opcional. Al buscarla, [Open-Meteo](https://open-meteo.com/) recibe el texto de búsqueda. El pronóstico usa coordenadas redondeadas. Los datos geográficos proceden de GeoNames.
- Las portadas animadas envían datos de la canción a Apple. El efecto de audio analiza la salida de sonido del equipo en memoria y utiliza doce niveles. Ambos están desactivados de forma predeterminada.
- El proyecto no incluye analítica propia ni requiere iniciar sesión en Spotify desde el panel.

## Licencia y contribuciones

Copyright © 2026 paell0. Night Drive se distribuye bajo [PolyForm Noncommercial 1.0.0](LICENSE). Puedes usarlo, crear un fork, modificarlo y redistribuirlo para fines no comerciales permitidos. Conserva la licencia o su URL y los avisos obligatorios. Este permiso excluye vender Night Drive, incluirlo en un producto de pago u ofrecerlo como servicio de pago.

[Las contribuciones mediante PR son bienvenidas](CONTRIBUTING.md). Los cambios se aportan bajo la misma licencia.

Proyecto independiente de la comunidad. Consulta los [créditos y pruebas](README.md#privacy-and-credits) y la [licencia del código](LICENSE).
