# rules
- 每个datas对应一个json表,不要嫌文件多
- 表格行从XlsData派生，所有.xlsx前四列固定为id/name/desc/tags；id/name必填，desc可空白。每张表都有Format行，tags格式填|，数据按增益|特殊填写，无标签留空导出[]；代码输入仍为可选字符串数组。
- FightDisplay是运行时展示输入，不要求表格元数据；单位模板同时继承XlsData和FightDisplayInput。
