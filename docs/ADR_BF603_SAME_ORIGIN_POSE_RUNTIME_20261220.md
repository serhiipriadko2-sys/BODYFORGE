# ADR BF-603 — same-origin pinned pose runtime

**ID:** ADR-BF603-SAME-ORIGIN-POSE-RUNTIME · **Дата:** 20.12.2026 · **Статус:** IMPLEMENTED (локальная реализация; не deployment и не field-валидация)
**Связанные файлы плана:** `BODYFORGE_MASTER_ROADMAP_20261124.md` §7.4, §8.2, BF-603, BF-604, BF-701
**Связанные ограничения:** Project Instructions (ADR для routing/connector/dependency policy), `docs/BODYFORGE_OFFLINE_CACHE_CONTRACT_20261127.md`

## 1. Context

До этого изменения приложение загружало runtime распознавания позы с двух сторонних источников:

- загрузчик и WebAssembly `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm/*` — 6 файлов, ≈39,7 МБ (SIMD, module и no-SIMD варианты);
- модель `https://storage.googleapis.com/mediapipe-models/.../pose_landmarker_lite.task` — 5 777 746 байт.

Факты, проверенные в этом изменении (FACT):

1. Камера — основной сценарий продукта, то есть сторонний CDN находился в критическом пути. Недоступность CDN = недоступная камера у всех пользователей сразу.
2. `FilesetResolver.forVisionTasks(CDN)` не проверял целостность загруженного WebAssembly; проверка байтов существовала только для модели (`poseModelIntegrity.ts`) и для офлайн-пакета.
3. Офлайн-пакет (`offlineCache.ts`) уже пинил те же 6 файлов и модель по SHA-256, но запрашивал WASM с CDN. То есть пакет и онлайн-путь использовали один и тот же сторонний хост.
4. Байты из `node_modules/@mediapipe/tasks-vision/wasm` **совпадают побайтово** с уже зафиксированными пинами (проверено `sha256sum`, 6/6).
5. CSP документа (`index.html`, meta) явно разрешал `connect-src` к CDN и к хранилищу модели. То есть политика была написана под сторонний runtime.

## 2. Decision

Отдавать pinned runtime с собственного origin под путём `/mediapipe/*` и убрать CDN из политики соединений.

1. `src/lib/poseRuntimeAssets.ts` — единственный источник правды: базовый путь `/mediapipe`, шесть имён, размеры и SHA-256.
2. `qa/local-mediapipe-wasm.ts` (Vite-плагин) — отдаёт эти файлы в dev и preview, эмитит их в `dist/mediapipe/` при сборке. Любое расхождение размера или дайджеста **останавливает сборку** (`Pose runtime digest differs from the pin`). Доступны только точные имена из allowlist: без листингов, без обхода каталога, без префиксных совпадений. Ответы: `Content-Type` (`application/wasm` / `text/javascript`), `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin`, `Accept-Ranges: none`.
3. `src/App.tsx` получает путь из `POSE_WASM_BASE`, а не из строкового литерала CDN.
4. `offlineCache.ts` использует те же same-origin ключи: офлайн-пакет теперь кеширует ровно те URL, которые приложение запрашивает. Дистанционно остаётся **только** модель (пин + побайтовая проверка).
5. Политика CSP: `connect-src 'self' <model.url>`; CDN удалён. `qa/pose-egress-policy.mjs` проверяет, что `WASM_URL` берётся из `POSE_WASM_BASE`, что базовый путь — именно `/mediapipe`, и что повторное разрешение CDN падает (`fail closed`).
6. Граница артефакта: `generatedName` в `qa/release-artifact-core.mjs` допускает ровно `mediapipe/vision_wasm_*.{js,wasm}` (два сегмента пути, шесть имён).

## 3. Alternatives

| Вариант | Почему не выбран |
|---|---|
| Оставить CDN | Сторонний сервис в критическом пути камеры; IP пользователя уходит третьей стороне; политика CSP вынужденно широкая; целостность не проверяется. |
| CDN + SRI | SRI нельзя применить к динамически загружаемому WebAssembly и к модулям, которые SDK подтягивает сам. |
| Только офлайн-кеш (как раньше) | Кеш требует предварительной подготовки пользователем и не решает первый запуск, dev/preview и доступность CDN. |
| Вендорить все 6 файлов в Git | 39,7 МБ бинарников в репозитории без выигрыша: те же байты уже приходят из locked-зависимости. |
| Отдавать только SIMD-вариант | Устройства без SIMD потеряли бы распознавание. Набор из 6 файлов соответствует уже принятому офлайн-пакету. |

## 4. Consequences / price

- `dist` растёт на ≈39,7 МБ статики (74 МБ в проверенной сборке). Файлы не входят в JS-бюджет entry и грузятся по требованию, но сервер должен отдавать ≈13,5 МБ на первый холодный запуск камеры (SIMD-вариант). CDN-кеш между сайтами больше не помогает: первый запуск на новом устройстве будет холодным.
- Первый запуск камеры зависит от собственного хостинга. Это осознанный обмен: контролируемая доступность и целостность вместо бесплатного глобального кеша.
- Модель по-прежнему внешняя: `storage.googleapis.com` остаётся в `connect-src`. Полный local-first runtime — отдельная задача (BF-603 остаток), требующая прав на распространение модели.
- Офлайн-кеши, созданные до изменения (ключи CDN), не распознаются как «свои» и **не удаляются**: `pruneRetiredOfflineCaches` сохраняет неизвестные кеши. Это безопасно, но занимает место до ручной очистки.
- Увеличен `dist`; проверка артефакта (`MAX_TOTAL_BYTES`) остаётся в пределах лимита.

## 5. Tests / QA

Локально выполнено (Linux, Node 22.22.3, без браузера):

| Проверка | Результат |
|---|---|
| `npx tsc -b` | PASS |
| `npx vitest run src/lib/poseRuntimeAssets.test.ts` | 8/8 PASS (байтовое совпадение с `node_modules`, middleware, emit в сборку) |
| `npx vitest run src/lib/offlineCache.test.ts src/lib/offlineWorker.test.ts src/lib/offlineClient.test.ts` | PASS |
| `npm test` (полный набор) | 2335 tests: PASS, 3 skipped |
| `npm run build` | PASS; `dist/mediapipe/*` = 6 файлов, SHA-256 совпадают с пинами |
| `node qa/bundle-on-demand.mjs` | PASS, entry 183 645 B (порог ≤397 408), initial 515 464 B |
| `node qa/third-party-notices.mjs` | PASS, notices 30 228 B |
| `node --test qa/*.test.mjs` | 635 pass / 11 fail — те же 11 платформенных падений, что и до изменения (см. §7) |
| Preview (`vite preview`): GET/HEAD `/mediapipe/*` | 200, точные байты и заголовки; неизвестные имена 404 |

Не выполнено (честно): браузерный прогон распознавания и офлайн-инференс (`qa:pose-egress`, `qa:offline-pose-*`, `qa:release`) требуют Windows + Chrome и в этой среде недоступны. CI-прогон на Windows остаётся обязательным гейтом.

## 6. Diff scope

`src/lib/poseRuntimeAssets.ts` (новый), `src/lib/poseRuntimeAssets.test.ts` (новый), `qa/local-mediapipe-wasm.ts` (новый), `vite.config.ts`, `src/App.tsx`, `src/lib/offlineCache.ts`, `src/lib/offlineCache.test.ts`, `index.html`, `qa/pose-egress-policy.mjs`, `qa/pose-egress-policy.test.mjs`, `qa/offline-worker-build.mjs`, `qa/offline-worker-build.test.mjs`, `qa/release-artifact-core.mjs`, `qa/release-rollback-gate-core.mjs`, `qa/release-rollback-gate.test.mjs`, `qa/historical-rollback-compatibility-e2e.mjs`, `qa/transactional-pilot-build.mjs`, `qa/pose-worker-spike.mjs`, `qa/third-party-notices.mjs`, `public/third-party-notices.txt`, этот ADR, README.

## 7. Known limitations

- 11 падений в `node --test qa/*.test.mjs` — платформенные, не связанные с этим изменением: `qa/mobile-lock-trace.test.mjs` требует `navigator.locks` (браузер), `qa/parallel-integration-check.test.mjs` вызывает `git --no-lazy-fetch` (git ≥ 2.42; в среде 2.39.5). CI на Windows их выполняет.
- Совместимость с браузерами не перепроверена в этой среде: путь проверен unit-тестами, сборкой и HTTP-семантикой preview.
- Модель остаётся внешней; «offline camera» без предварительной подготовки пакета не достигнут.

## 8. Rollback

1. Вернуть `const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm'` и строку CSP с CDN.
2. В `offlineCache.ts` вернуть CDN-ключи (`POSE_CACHE_ASSETS`) и правило `remote` для шести файлов.
3. Удалить плагин из `vite.config.ts` (файлы плагина и `dist/mediapipe` можно оставить — они безвредны, но не должны попадать в релиз после отката).
4. Прогнать `npm test`, `npm run build`, `node qa/pose-egress-policy.test.mjs`.

Откат не затрагивает сохранения игрока, экономику и прогресс.

## 9. ΔDΩΛ

**∆** Сторонний CDN удалён из критического пути камеры: 6 pinned файлов runtime отдаются с собственного origin, CSP сужена, офлайн-пакет использует те же URL, целостность проверяется при сборке и unit-тестом.
**D** Evidence: `sha256sum` 6/6 совпадений с `node_modules`; `dist/mediapipe` = пины; HTTP-проверки preview; 2335 unit tests; build; bundle gate; notices gate; ADR + обновлённая политика egress.
**Ω** 88% — высокая уверенность в кодовом пути, байтовой целостности и политике; понижена из-за отсутствия браузерного и полевого прогона в этой среде.
**Λ** Пересмотр при: изменении версии `@mediapipe/tasks-vision`; переводе модели на local-first; появлении ограничения хостинга по трафику; любом падении Windows CI на `pose-egress`/`offline-pose` гейтах.
