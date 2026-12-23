# Local face tracking resources

All runtime files are unmodified Google MediaPipe distribution artifacts. Video analysis runs in the browser. This folder contains the SIMD WebAssembly build only. The application serves these files locally on demand.

## MediaPipe Tasks Vision 0.10.21

The npm package [@mediapipe/tasks-vision](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.21) declares Apache-2.0. [Upstream package archive](https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.21.tgz) verified against its npm SHA-512 integrity before extraction.

| File | SHA-256 |
| --- | --- |
| vision_bundle.mjs | 40f4123dfcd75cfa58add046919cc6f52fde66f009ff582997c09ba54c6ba27c |
| wasm/vision_wasm_internal.js | 4a97e2520ba506c680ecd6ba6acfb146888afa0e2746d57f205352bc6ebb82eb |
| wasm/vision_wasm_internal.wasm | f00ec4731faa23b3e714d00e88d4d10e2df5c0a427d3a2b4ae6e3526fdd14ef7 |

## MediaPipe Face Landmarker

[Google Face Landmarker, float16 version 1](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) from the [Google AI Edge guide](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker?tab=Web).

| File | SHA-256 |
| --- | --- |
| face_landmarker.task | 64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff |

## Licensing

MediaPipe Authors and Google. See [LICENSE.txt](LICENSE.txt), copied from the [upstream MediaPipe license](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE). For model licensing context and exceptions consult [upstream issue 6355](https://github.com/google-ai-edge/mediapipe/issues/6355). The bundle contains no separate license file. Keep this provenance and the upstream license with redistributed resources.
