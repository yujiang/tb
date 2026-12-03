# XLS组队

[返回目录](./index.md) · [示例表及完整接入代码](../../resource/assets/xls/README.md)

源码：[CreateSideByXls.ts](../../src/fight/CreateSideByXls.ts)。这些是模拟表格的宿主装配结构，不改变原生 `MonsterData.attr: FightAttr`。

先调用 `initFightXls(tables, random)` 绑定组队表和随机源；技能、Buff和被动须先注册，可调用initAllDatas；随后 `createSideByXls(sideId)` 返回新FightSide。宿主加载JSON、设置全局规则和常量后创建双方，最后调用Fight.createSide自动建图。单位构造时由FightUnit分配全局战斗UID（1～1,000,000，超出回到1），初始化不重置；原始单位表ID保存在dataId和display.dataId，0仍是有效表ID。随机函数须返回[0,1)，可注册为 `() => fight.random()`，宠物随机落位继续消耗同一战斗的随机状态。

共享初始化覆盖当前组队依赖，不持有地图。创建函数同步捕获当次依赖；后续初始化只影响之后的创建。文件加载、输入循环和战斗中换宠不在此入口内。

## XlsUnitData / XlsUserData

`XlsAttrData`（属性表）新增可选 `sex?: SexEnum`，原样传入 `FightAttr.sex`：`Male=0`男性、`Famale=1`女性、`Monster=2`不参与男女判断；空白也不触发男女条件 Buff。显式attr引用与按type/grade/diff查找均保留此字段，等级成长只沿用基准行性别，不与成长行相加或覆盖。工作簿见[attr.xlsx](../../resource/assets/xls/attr.xlsx)，示例Buff 228/229见[Buff字典](./Buff与被动.md#怜香惜玉与楚楚可怜)。

所有表格行均继承[XlsData公共字段](./配置总览.md)：id/name必填，desc/tags可省略，工作簿前四列固定为id/name/desc/tags。

继承MonsterData中的id、展示、学习、装配及extraAction字段，详见[怪物与行为](./怪物与行为.md)。AI应用于怪物与战士，规则、固定输入与extraAction仍只由怪物入口展开；玩家、战士与宠物共用技能、被动及装配流程。

XlsUserData移除attackSkill、fbackSkill、supportSkill、ultimateSkill四个直接装配字段，user表中也不提供这些列，仍允许被动装配。summon保留这些可选字段，当前示例填0；monster维持模板装配。

| 字段 | 含义、默认与入口 |
| --- | --- |
| attr? | 显式属性表整数ID，0有效；优先于grade/diff，错误ID和类型不匹配报错，不回退 |
| character? | 继承MonsterData：客户端人物描述表数字编号，0有效，省略无特征；进入display |
| weaponName? | 继承MonsterData：实际兵器显示名称，省略无专属名称；进入display供MUD的$w读取 |
| wugong?/neigong?/qinggong? | 继承MonsterData：分别引用passive表的格挡/减伤/闪避文案；省略补0，仅表现，不自动学习 |
| grade? | 未填attr时必填，非负安全整数或整数闭区间[min,max]，如52或[50,54]；实例生成时均匀抽等级，不是技能等级 |
| diff? | 未填attr时必填，1～5整数或整数闭区间[min,max]，如[1,3]；等级后独立抽样，按抽中的难度查表 |
| gradeType? | avg取参考玩家平均等级，max取最高等级；由createMonsterByGrade传入，替代grade且不抽等级；省略按grade；显式attr优先并忽略此项 |
| dieStay | monster、soldier及summon（含临时宠物）：布尔值，默认false；真实死亡后dismiss离场，true保留尸体用于复活和守尸；玩家忽略 |
| aiId? | 怪物或战士的AI表ID，省略无AI并回退普通攻击；查找失败报错，每单位新建AI实例 |
| ruleIds? | 怪物rule表ID数组，省略空；按顺序创建独立实例，不共享监听和计数 |
| parrySkill? | 玩家、战士、宠物和怪物的初始已学招架技能ID，省略不变，0卸下；招架技能中的fbackSkill指定临时反击，须同时学习；整action结束恢复原反击装配 |
| fightSummon? | 仅user：出战宠物summon表ID，省略不出战，0有效，可同时出现在summons中 |
| fightSoldiers? | 仅user：soldier表ID数组，省略空，0有效，可重复并生成独立UID；只在该方为单人user时按序上场，多人忽略 |
| zhen? | 仅user：单人共享阵法ID，0有效；首位给玩家，后续给fightSoldiers；省略沿用side.zhen，多人忽略，地图尺寸也取实际阵法 |
| zhenPos? | 仅user：单人队按玩家、fightSoldiers顺序指定阵法槽位下标，省略为[0,1,2,...]；使用实际阵法，独立于side.zhenPos，多人忽略 |
| summons? | 仅user：可替换宠物ID数组，省略空；每个ID必须存在，初始仅生成fightSummon，其余注册按需创建工厂；每只本场只出战一次 |

显式attr时单位的grade/diff不参与属性选择，战斗等级使用属性行grade。每次展开都创建独立FightAttr及嵌套对象，不修改表格行。

## XlsSideData

| 字段 | 含义、范围与默认 |
| --- | --- |
| id | 队伍模板整数ID，0有效，不是阵营编号0/1 |
| name | 必填编辑名称，可为空字符串，不参与战斗 |
| type | 必填user或monster，整队只查询这一类单位表，不支持summon队或混填 |
| unitAttrs | 必填模板ID数组，允许重复模板，但运行UID必须各自独立 |
| zhen | 必填阵法ID，读取mapsize和pos；多人玩家/怪物按unitAttrs排序，单人user可被user.zhen覆盖；阵位数量不足报错 |
| nextBo? | 全灭后生成的下一波side表ID，正整数；省略或0表示末波。沿用原建队的表、战斗随机源与参考等级，新波地图尺寸须与战场一致 |
| zhenPos? | 多人玩家与怪物队按unitAttrs顺序指定阵法槽位下标，省略为[0,1,2,...]；单人user使用user.zhenPos |

## ZhenData

| 字段 | 含义、范围与默认 |
| --- | --- |
| id | 阵法ID，0有效 |
| mapsize? | 地图[宽,高]，正安全整数；XLS入口必填，旧MonsterSide入口可省略 |
| pos | 槽位对应的地图位置，位置为y*nx+x；XLS按zhenPos选择槽位，旧MonsterSide直接取前N项 |
| zhenSkill? | 阵法公共被动ID，省略或0不附加；XLS中占主阵位的玩家、战士及怪物获得，宠物不继承 |
| zhenLevel? | 公共被动等级，非负整数，省略为1，显式0级有效 |
| posSkills? | 与pos下标一一对应的额外被动ID，固定1级；省略、缺少对应项或0均无位置被动 |

例如`pos=[6,4,0]`、`zhenPos=[2,0,1]`，三个单位依次放在地图位置`0、6、4`，分别获得`posSkills[2]、posSkills[0]、posSkills[1]`。映射填写时须覆盖成员数，实际使用项必须是非负安全整数且小于pos长度，选出的位置不能重复或越界；多余映射项忽略。宠物只避让实际选中的主阵位。

`createUnit`在初始化时依次合并模板被动、zhenSkill和当前槽位被动，统一走原有被动流程，保留模板显式装配的优先级，不修改表格配置。战士的延迟工厂保留其槽位被动；普通、备用及临时宠物均不继承阵法被动。旧`MonsterSide`入口仍只使用站位。

阵法 `mapsize:[宽,高]` 在XLS组队入口必填，两个元素都是正安全整数，如[5,5]，支持非正方形。生成的FightSide持有尺寸副本，原表后续修改不改变已有队伍。Fight.createSide要求双方尺寸一致；没有地图则自动建图，有地图则校验尺寸；都不带mapsize的旧FightSide仍沿用原行为。

先验证并预留所有主人/怪物阵位，阵位越界或重复报错。玩家队每个主人后加入其出战宠物，依次尝试前 `(x,y-1)`、左 `(x-1,y)`、右 `(x+1,y)`、后 `(x,y+1)` 的空格，越界或占用则跳过。四邻都不可用才用初始化注册的random选择全图空格；无空格报错。确定性邻格不抽样，仅剩一个空格时也无需抽样。

宠物不能抢占尚未创建的主人阵位，也不能与其他宠物重叠。宠物的 `user` 绑定主人运行UID。替补不占阵位；返回数组中的顺序不代表前后排，站位看pos。

## XlsAttrData

| 字段 | 含义、单位与展开 |
| --- | --- |
| id | 属性表整数ID，0有效，用于显式引用 |
| name | 必填编辑名称，可为空字符串 |
| type | 必填user/summon/monster/soldier，显式引用也校验类型；soldier用于soldier表 |
| grade | 非负整数基准等级，组合键之一；非显式attr时FightAttr.grade为单位实际抽出的目标等级 |
| diff | 整数1～5，组合键之一；同type/grade/diff必须唯一 |
| levelXls? | 每级成长的attr行ID，0有效；同类型数值成长，省略时只支持精确等级，不递归展开引用 |
| hp | 正数生命点，同时初始化point.hp/hpMax |
| mp | 非负法力点，同时初始化point.mp/mpMax |
| speed | 基础速度点数 |
| career | 职业字符串，AI精确匹配 |
| weapon | WeaponEnum数值，0无兵器 |
| charProp / weaponProp | PropEnum人物/武器五行，0无五行 |
| physic / magic | 物理/魔法属性分组；base填写基础值，kill/next/spread/fback填写增量，initAllDatas导入时与base相加；{}或省略沿用base，final独立 |
| heal / poison | 治疗和毒伤的BaseAttack对象；省略或未配置的数值默认0 |
| spMax / jpMax | 非负资源上限点数，省略为0，初始sp/jp均0 |
| damageLimit | 非负单次输出伤害上限点数，省略或0不限 |

非零基础值明确填写，例如hit:100；默认普攻发动概率放在技能表rand中。阶段增量显式0表示不增加，负数表示减少；导入时各阶段得到独立的base+增量对象。直接调用resolveXlsAttr不再叠加base，需要传已合并的数据。mp、speed、weapon、charProp和weaponProp省略时也为0。公共资源增长属性使用全局配置。

### 浮动等级与成长

`createMonsterByGrade(sideId, { avg: 44, max: 48 })`创建monster队伍，复用普通XLS建队、阵法、AI、规则和成长流程。avg/max须为非负安全整数且avg<=max；只保存在本次创建上下文中，不修改全局依赖或模板。gradeType配置但未提供参数时明确报错；显式attr不受影响。直接调用`resolveXlsAttr(tables,type,unit,random?,grades?)`时也可在第五项传入参考等级。

fmud先按原流程创建A方，只统计其中玩家（不含战士与普通/临时宠物）：avg为平均等级向下取整，max为最高等级。当B方为monster且A方存在玩家时，调用createMonsterByGrade；A方没有玩家时维持普通建队，B方动态gradeType因没有参考参数而报错。B方非monster时仍走普通入口，不反过来改变A方等级。

未显式指定attr时，先抽grade再抽diff。区间两端均包含，必须是合法整数且min<=max；标量和[min,min]不抽样。建队、备用及临时宠物工厂使用所属队伍创建时绑定的随机源，每次生成分别抽样；同种子和相同生成顺序可复现。直接调用`resolveXlsAttr(tables,type,unit,random?)`时，非等端区间必须在第四项传入战斗随机源，返回值须在[0,1)。

按同type、同diff下不超过目标等级的最高基准grade查找，重复基准档报错，不跨类型或难度回退。例如目标52级，最高可用档为50级，其levelXls=6100，则结果为`50级基准行 + 2 × attr[6100]`；若已有52档则直接取52档，若已到60档则从60档起算。没有低于或等于目标等级的档位、需要成长但未配levelXls、引用缺失或类型不匹配均报错。

成长仅计算hp/mp/spMax/jpMax、speed、damageLimit及physic/magic所有阶段和final、heal/poison的数值。hp/mp同时初始化当前值和上限，sp/jp仍从0开始；ID、type、grade/diff、职业、兵器与五行不相加。成长行的grade/diff等分类字段不作为成长数值，需避免与同类型基准档的组合键重复。基准行和成长行的base均由initAllDatas先合并到各阶段，运行时只乘等级差一次，不修改原表。levelXls不递归引用。

显式unit.attr保持原优先级：忽略grade/diff及其区间，不抽样、不按levelXls成长，等级仍取指定属性行grade。新增区间会消耗随机数，可能改变之后战斗抽样结果，宿主应将这类配置变化计入规则版本。

## FightXlsTables

各字段均为按ID索引的JSON对象：attr、user、summon、monster、side、zhen、skill、buff、passive、ai、rule，必填，空表用空对象；另有soldier战士表，可在旧宿主中省略，但fightSoldiers引用时必须提供对应模板。initAllDatas读取soldier_xls.json并调用initSoldiers；旧目录缺失此文件返回空表，JSON损坏仍报错。创建队伍前注册skill/buff/passive；其余按引用读取。重复模块注册ID沿用已有注册表覆盖规则，宿主不要在同一规则版本下混用不同表内容。

fight、fight_global、fight_const由宿主单独用于Fight构造及全局初始化，不属于组队函数的必需字段。


技能func=tempSummon按tempSummon列指定summon表ID，不要求列在玩家的summons中。initFightXls组队会绑定全表临时工厂；每次施法创建独立临时宠物，只替换同主临时槽，和普通fightSummon分开。示例技能157引用322；将技能157加入玩家skills即可在fmud施放。详见[技能配置](技能配置.md#临时召唤技能)。


## 单人玩家与战士

战士使用`soldier.xlsx`（沿用本项目XLSX导表格式），导出`soldier_xls.json`；表名、运行类型及属性分类统一为`soldier`，通过`tables.soldier`读取。XlsSoldierData复用XlsUnitData，属性、学习、被动、装配、人物表达字段见本页共同字典；aiId引用AI表，dieStay默认false死亡离场、true留尸。属性须使用type=soldier的预设，不能直接引用user或summon分类。

仅`side.type='user' && side.unitAttrs.length===1`时展开该玩家的fightSoldiers。实际阵法取`user.zhen ?? side.zhen`，首位放玩家，后续位置按fightSoldiers顺序放战士，再生成普通宠物。预留玩家和战士的全部主阵位，宠物按前/左/右/后再随机找空位。多人user忽略个人fightSoldiers和zhen，怪物队保持原流程。地图宽高分别校验，拒绝阵位不足、重复、越界及未知模板。模板可重复，运行UID、属性、技能和AI实例均独立。

战士的user绑定主人UID；owner.soldiers为已选模板登记新实例工厂，同模板重复出战仍只登记一个工厂键。Fight.getFightSummon只查普通宠物，不把战士当作宠物替换槽。FightUnitSoldier.needInput按共享FightGlobalData.loopType决定：pc/yanyu=true；pc逐单位等待指令，yanyu可提交即时技能且不占普通行动位；west=false，由AI自动行动，aiId省略或AI无候选时退回普通攻击流程。技能费用与冷却沿用普通单位流程。

示例：玩家314配置fightSoldiers=[331,332]、zhen=341；队伍355仅引用314。上场为佣兵队长、佣兵刀客、佣兵术士和灵狼；队伍自身zhen=342，用于演示单人时被玩家阵法覆盖。`npm run fmud -- 361 355 352 --no-color`可试玩，loopType取选用的全局配置。源码还保留从FightUnitUser模块导入FightUnitSummon的兼容入口。

组队代码按职责拆分：createSideByXls只查队伍并分流，内部createSolo处理单人玩家与战士，createParty处理多人玩家及怪物队；createSideContext集中验证地图和预留阵位，createUnit/addUnit分开实例创建与站位入队，addUserSummons统一注册临时/备用工厂并安排出战宠物。辅助函数不新增公共调用入口，延迟工厂继续捕获所属队伍创建时的表格依赖及随机源。

换波在完整动作及其反应链结束后的胜负检查中执行。旧单位永久离场并清理监听及剩余行动，另一方资源、当前回合、阵营贡献和每回合大招限制继续保留。新单位从下一回合行动。循环依次广播 `[nextBo, 下一波side表ID, 阵营0或1]` 和 `[side, 阵营0或1, 新单位完整数据数组]`；客户端复用 `side` 消息替换阵营。`processUnit/executeUnit` 返回的 `ctx.msgs` 也包含创建消息。直接调用 `checkOutcome/resolveAction` 等没有动作上下文返回值的边界时，宿主可用 `takeOutcomeMsgs()` 取走换波消息；使用循环时自动广播。配置不存在、地图不匹配、空波次或UID重复会抛错，循环按结算异常统一收尾。

## FormTypeData

`formation.xlsx`导出`form_type`，其行继承`XlsData`。它保留宿主阵法资料，与战斗用`ZhenData`分别配置；本库不会根据本表自动装配被动、解锁阵法或创建地图。除公共字段外，下列字段均可省略，不设置统一默认值。

| 字段 | 含义与入口差异 |
| --- | --- |
| Icon | 宿主图标资源编号，不参与结算 |
| Pskills | 宿主公共被动编号数组；仅保留，不按passive表自动校验或装配 |
| Pos | 站位编号1～9到被动编号数组的分组对象；不是地图坐标 |
| Replace | 可替换的旧form_type行编号，升级关系由宿主解释 |
| Places | 宿主站位编号排列，不自动创建FightMap |
| canUse | 允许使用的宿主站位编号数组，不等同ZhenData.pos |
| MaxFight | 宿主最大上阵人数；战斗位置仍由ZhenData提供 |
| unlockGrade | 宿主解锁等级，本库不执行解锁判断 |
