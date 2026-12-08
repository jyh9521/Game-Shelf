# 测试目录

- `unit/`：单元测试（`npm test`），不依赖数据库、浏览器或网络，CI 中运行。
- `release/`：各版本的 Docker 发布验收脚本，`npm run test:release` 运行与当前版本号对应的脚本；旧版本脚本保留用于回溯。
- 根目录：冒烟 / 集成脚本（`*-smoke.mjs`、`api-integration.mjs` 等）及其共用的 fixture（`*-fixture(s).cjs`、`*-checks.mjs`）。这些脚本需要已构建的应用、独立测试库，部分需要本机浏览器或 Docker。发布脚本会把 `tests/` 挂载为容器内 `/qa`，fixture 需保留在根目录。
