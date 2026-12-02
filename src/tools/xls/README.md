# XLS 监听导表

项目根目录运行：

```bat
watch_xls.bat
```

批处理会先构建，再启动 `bin-debug/tools/xls/watch_xls.js`，从其他工作目录调用也会先定位到项目根目录。首次启动扫描现有工作簿，之后监听保存和新增；按 Ctrl+C 结束。依赖通过项目的 `npm install` 安装，均为开发依赖。

默认路径：

| 用途 | 路径 |
| --- | --- |
| XLSX 来源，含子目录 | `resource/assets/xls` |
| JSON 输出 | `resource/assets/json` |
| 函数单元格的 TypeScript 输出 | `resource/assets/xls-functions` |

输出沿用原工具规则，以工作表名命名为 `<sheet>_xls.json`，按 ID 保存对象，增量更新已有行；保留中文说明行、英文表头、Group 分组、Desc/Func 行和函数单元格处理。函数文件作为工具产物保存，不混入战斗库源码编译。

仓库中所有工作表均有一行 `Format`（首列大小写均可），位于说明行之后、数据之前。`Desc`只放文字说明，原先在Desc填写的转换标记改填Format。Group继续负责字段分组，旧Group转换标记保留兼容。

| Format标记 | 单元格写法与导出行为 |
| --- | --- |
| `|` | 字符串按竖线分隔，例如`增益|特殊`导出`["增益","特殊"]`；单标签也导出数组，空白或缺失导出`[]`；保留各项原有空格和中间空项 |
| `{}` | 非空单元格必须为JSON5对象；空白省略该字段 |
| `[]` | 非空单元格必须为JSON5数组；空白省略该字段 |
| `cn` | 沿用原有中文文本格式转换 |
| `#` | 沿用原有章节文本转换，换行转为`#r`，双引号转为中文引号 |

Format行不导出为数据，也不参与ID重复检查。对象/数组不匹配或解析失败时停止导出该工作表，错误包含工作表、Excel行号和字段名。未填写格式的列沿用通用解析。

当前 `formation.xlsx` 的工作表名是 `form_type`，因此输出 `resource/assets/json/form_type_xls.json`。它含有 `Places/canUse` 数组及 `Pos` 分组对象，原工作簿无需关闭或修改格式。

仓库中所有配置工作表前四列固定为`id、name、desc、tags`。表格行继承`XlsData`：id/name必填，desc可空白。tags列的Format固定填`|`，数据直接填写`增益|特殊`，无标签留空，不再填写JSON数组文本。`formation.xlsx`原有`Id/Name/Desc`已迁移为小写；其余宿主阵法字段及分组保持原有含义。

## 单次检查及自定义目录

```bat
watch_xls.bat --once
watch_xls.bat --once "D:\tables" "D:\output\json" "D:\output\functions"
```

也可以构建后直接执行，省去重复构建：

```text
node bin-debug/tools/xls/watch_xls.js
node bin-debug/tools/xls/watch_xls.js --once
node bin-debug/tools/xls/watch_xls.js <来源目录> <JSON目录> <函数目录>
```

自定义相对目录按项目根目录解析。`--once` 导出完成即退出，出错返回非零状态；监听模式记录错误并继续等待下次保存。格式错误的中间数据写到 JSON 目录相邻的 `error` 目录，错误日志包含工作簿和工作表信息。

监听会等待文件写入稳定，忽略 `~$` 等以 `~` 开头的办公软件临时文件，并用内容 SHA-1 跳过重复保存。只有导出成功后才更新内容缓存，多个文件的导出串行处理，避免同时写同一 JSON。JSON 内容未改变时不重写文件。

`tests/core/xls/test_xls.ts` 使用实际阵法工作簿检查导出、数组保留、未变化不重写，以及临时副本的真实文件监听更新。测试不修改原工作簿。
