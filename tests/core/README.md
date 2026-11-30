# 自动测试分类

所有自动测试使用 TypeScript。`npm test` 先构建源码和测试，再执行本目录各分类下的编译产物以及 `tests/report/` 的测试；不直接运行 TS，也不保留 CJS 测试源文件。

| 目录 | 覆盖范围 |
| --- | --- |
| ai | AI 决策、规则和生命周期 |
| attr | 属性重算、成长、资源、费用及伤害边界 |
| buff | Buff、被动、状态、保护与事件次数 |
| client | 客户端状态、协议、单位表现和 fmud |
| fight | 全局配置、调试、事件顺序和综合战斗回归 |
| loop | PC、烟雨、循环生命周期及逃跑 |
| package | 正式包入口、导出和声明文件 |
| skill | 技能结算、子技能及各种技能机制 |
| target | 地图、对位及动作目标选择 |
| unit | 单位死亡、离场、怪物模板、战士和召唤物 |
| xls | 表格导入导出、建队、阵法和等级配置 |

新增测试放入对应分类，文件名沿用 `test_*.ts`。跨领域的大型历史回归暂放 `fight/`，无需为本次整理改写场景。共享夹具放在 `tests/fixtures/`，手写示例仍在 `tests/simple/`。

测试表格及临时注册的配置 ID 统一小于 1000，迁移时同步所有引用。`npm test` 预加载 `tests/fixtures/test_id_guard.ts`，检查每次实际注册的 ID（包括动态计算结果）；单位 UID、属性和种子等普通数值不受限制。共享夹具保留 800～997，各测试文件的独立夹具使用 400～799；不同测试文件由 Node 独立进程运行，同一进程中仍需避免注册冲突。

单独验证某一分类，例如：

```sh
npm run test:build
node --require ./.test-build/tests/fixtures/test_id_guard.js --test .test-build/tests/core/unit/*.js
```
