# Evaluación de generación local de imágenes en navegador

Fecha: 2026-11-29  
Rama evaluada: `fix/director-quota-resume-20261123`  
Estado: evaluación técnica; no habilitado en producción.

## Objetivo

Encontrar un productor de ilustraciones 2D originales que pueda ejecutarse en el navegador, sin llamadas a proveedores de inferencia de pago, y entregar imágenes locales que el renderer de J.A.I. pueda almacenar, animar y exportar.

El estilo requerido permanece fijado por `api/visual-style-profiles.js`: motion graphics/editorial 2D, fondos navy, acentos cian y madera/luz cálida, capas separables y movimiento con intención narrativa.

## Hallazgos verificados

### Arquitectura actual de J.A.I.

- La aplicación se publica como página estática y usa módulos ES directamente; `package.json` no declara Vite ni otro bundler.
- El renderer ya acepta recursos de imagen locales mediante `prepareVisualAsset()` y `drawPreparedVisualNow()`. Por tanto, el contrato de salida útil es un `Blob` de imagen importable al almacén de recursos, no una URL remota efímera.
- La aplicación puede conservar el flujo de producción actual si un productor futuro devuelve imágenes locales compatibles con ese contrato.

### web-txt2img

Repositorio evaluado: https://github.com/lacerbi/web-txt2img

- La librería declara licencia MIT, pero eso no concede automáticamente derechos sobre los pesos de los modelos.
- Su integración recomendada crea un módulo Worker con `new Worker(new URL('./host.js', import.meta.url), { type: 'module' })`. La documentación del proyecto recomienda un bundler y su ejemplo de publicación usa Vite.
- No es una dependencia que se pueda añadir con seguridad al HTML estático actual copiando solamente un import: habría que resolver worker, runtime, dependencias opcionales, rutas de assets y publicación en GitHub Pages.

### Janus-Pro-1B

- El adapter de la librería carga `onnx-community/Janus-Pro-1B-ONNX` mediante Transformers.js y requiere WebGPU.
- Tamaño aproximado publicado por el registro de la librería: 2.25 GB.
- El adapter expone prompt como único control de generación; no ofrece seed ni control de tamaño.
- El modelo original declara que el uso de los pesos está sujeto a DeepSeek Model License, aunque el repositorio de código sea MIT.
- No se ha descargado ni ejecutado el modelo en este proyecto. No hay prueba de calidad, consistencia de estilo ni compatibilidad con los dispositivos de usuarios.

**Evaluación:** técnicamente puede producir imágenes en navegador, pero no es todavía una elección aceptable para el productor de J.A.I.: peso alto, WebGPU obligatorio, salida/control limitados para continuidad visual y licencia de pesos separada. No integrar sin resolver esos puntos y medir resultados reales.

### SD-Turbo

- Tamaño aproximado del registro de web-txt2img: 2.34 GB; requiere WebGPU para uso fiable y su alternativa WASM está marcada experimental/no recomendada.
- La implementación de `sd-turbo.ts` se describe a sí misma como scaffold y marca el pipeline ONNX real como pendiente; no debe tratarse como generador listo.
- En esta implementación solo se admite 512×512; no tiene control de prompt negativo y el modelo base advierte menor alineación de prompt, limitaciones con texto legible y problemas con caras/personas.
- La ficha del modelo remite a la licencia de Stability AI para uso comercial; la librería MIT no sustituye esa licencia.

**Evaluación:** descartado como integración inmediata. El adapter no está terminado y su salida cuadrada/limitaciones no encajan bien con escenas verticales 9:16.

## Decisión

No integrar todavía Janus-Pro-1B ni SD-Turbo. Hacerlo ahora añadiría una descarga de más de 2 GB y dependencias de ejecución/publicación sin demostrar que J.A.I. pueda generar escenas con el estilo fijo ni mantener continuidad entre tomas.

No se han realizado descargas de pesos, llamadas a proveedores de IA, despliegues ni cambios en producción.

## Criterios para aceptar el siguiente candidato

1. Licencia de pesos compatible con el uso previsto de J.A.I., revisada por separado de la licencia del wrapper.
2. Tamaño y memoria razonables para equipos de usuarios, con estimación real de descarga y opción clara de cancelar.
3. Compatibilidad comprobable con la publicación estática actual o una migración de build deliberada y probada.
4. Salida de imagen local (`Blob`) integrable con `jai-visual-asset-store.js` y `jai-media-renderer.js`.
5. Prueba real de varias escenas del mismo tema: identidad visual consistente, composición 9:16, objetos legibles y capas/elementos adecuados para animación.
6. Si el modelo no puede garantizar seed o continuidad, la inspección debe detectarlo y no declarar el bloque visual completo.

## Próximo paso técnico

Buscar y comparar modelos locales más pequeños o una vía de ilustración 2D procedural/paramétrica que produzca capas editables. Solo después de elegir un candidato con licencia y requisitos compatibles se construirá un prototipo aislado y se medirán descarga, memoria, tiempo y calidad.