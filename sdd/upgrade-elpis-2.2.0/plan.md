# 实施计划

1. 在隔离副本用原锁文件执行 `npm ci` 并建立基线。
2. 精确固定框架版本，由 npm 更新锁文件，复跑 `npm run build && npm test`。同步双语徽标和部署链接。离线 Job 仍会写入快照和日报，仅在副本构建并核对 public/snapshot.js。
3. 核对正式包内容和工作区差异，在框架仓库执行 `npm run compat -- --project elpis-radar`。若升级失败，恢复原清单、锁文件和依赖目录。
