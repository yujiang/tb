# Buff 与被动

[返回目录](./index.md) · [属性字典](./属性与选目标.md)

源码：[StaticData](../../src/fight/Buffs/StaticData.ts)、[BuffData](../../src/fight/Buffs/BuffDatas.ts)、[PassiveData](../../src/fight/Passives/PassiveDatas.ts)。

## StaticData：两者继承的全部字段

BuffData 和 PassiveData 都包含下面这些字段；“只要是状态 Buff 就不用填属性配置”并不成立，空的增量应填 `{}`，空列表填 `[]`。

| 字段 | 含义 | 使用规则 |
| --- | --- | --- |
| `id` | Buff 或被动表 ID | 非零，按对应注册表查询 |
| `name` | 名称 | 宿主展示/客户端本地文案 |
| `desc` | 说明 | 继承XlsData，可省略或为空字符串，不参与结算 |
| `status` | 状态字符串列表 | 必填，可 []；如封印、沉默、眩晕、禁疗 |
| `tags` | 分类标签列表 | 必填，可 []；用于查找/驱散，不代替独立行为字段 |
| `magic` | 修改哪种攻击组 | true 为魔法，false 为物理；heal/poison 由 attackType 直接决定 |
| `attackType` | 修改阶段/公式组 | base/next/kill/spread/fback/heal/poison；未知名字在属性重算时报错 |
| `attack` | BaseAttack 固定增量 | 可 {}；作用于指定阶段 |
| `final` | FinalAttack 固定增量 | 可 {}；作用于所选物理/魔法组；heal/poison 当前不应用 final |
| `attackLevel` | 每级 BaseAttack 增量 | 可省略，乘 Buff/被动自身等级，0 级保留固定值 |
| `finalLevel` | 每级 FinalAttack 增量 | 可省略，乘 Buff/被动自身等级 |
| `attr` | CommonAttr 公共属性固定增量 | 可省略，字段为 speed/damageLimit/jpAdd/spHurtRate/spOutputRate；不受 magic/attackType 分组影响，可为负数作修正，damageLimit 合并后最低 0，0 表示不限伤 |
| `attrLevel` | 每级 CommonAttr 增量 | 可省略，字段同 attr，乘 Buff/被动自身等级；0 级保留固定增量 |

`CommonAttr` 字段沿用 [FightAttr 属性字典](./属性与选目标.md) 的单位：`speed` 为速度点数，`damageLimit` 为自身每次造成伤害的生命点数上限，`jpAdd` 为每次有效行动条推进增加的集气点数，`spHurtRate/spOutputRate` 为每点实际受伤/输出（含治疗）增加的怒气倍率。每次从 `attrOri` 重算，当前值存于 `attr`，重复重算不累加；只配置公共属性的 Buff 和被动也会参与重算。所有增量合并后，damageLimit 和三个资源增长属性最低截断到 0；damageLimit 为 0 表示不限伤。移除 Buff 后恢复其余来源计算的属性，不重置当前 HP/MP/SP/JP。

状态和属性、周期、特殊类并不互斥，不需要另设一个互斥的 Buff type。

缠绕映射为 `move` 禁止，不禁止整个行动或接受攻击。技能表的 `nomove` 省略/0 表示需要移动，1 表示原地施法；缠绕下只允许 `nomove: 1` 的技能。未装配技能的普通攻击默认需要移动；原地普攻可装配 `nomove: 1` 的技能。提交和执行均检查，连招、追击、溅射、反击和协战独立使用各自技能的配置，周期 Buff 效果不要求施加者移动。

`FightStatus` 将自身行动限制与受作用限制分开；休息映射为独立 `action`，统一通过 `isForbid("action")` 跳过主动行动（含防御），但仍允许 West 提交指令，支持 Buff 和被动：`isForbid(action)` 判断自身能否行动，`isForbidBeAction(action)` 判断能否接受对应作用。受作用表中，石化和死亡禁止 `attack/skill`；禁疗禁止 `heal`，禁毒禁止 `poison`，禁复活禁止 `relife`。死亡同时识别单位真实死亡和配置的“死亡”状态，状态可以来自 Buff 或被动。

技能选目标经 `FightSkill.canTarget` 使用这张表：普通物理攻击检查 `attack`，其他非复活技能检查 `skill`，并叠加各自 `func` 的限制。复活只检查独立 `relife` 入口，还要求真实死亡且复活量大于零，因此不会被普通受击的死亡限制拦住。

每段攻击执行前也复查 `canTarget`，包括普通和配置反击。原攻击者在首击后被石化等变得不可受作用时，不再受到反击；不重选反击目标，不抽取反击概率、不增加配置反击次数。状态解除后恢复。此检查不限制普通比例反伤。

## BuffData 自身字段

### 怜香惜玉与楚楚可怜

基础 Buff 字段照常填写，特殊类配置如下：

| Buff | `class` | 持有者与效果 |
| --- | --- | --- |
| 怜香惜玉 | `lianxiangxiyu` | 攻击者持有；受击者 `attr.sex === SexEnum.Famale` 时造成的伤害乘sexDamageRate，默认0.5 |
| 楚楚可怜 | `chuchukelian` | 受击者持有；攻击者 `attr.sex === SexEnum.Male` 时受到的伤害乘sexDamageRate，默认0.5 |

`FightAttr.sex` 使用 `SexEnum { Male, Famale, Monster }`，数值依次为0、1、2；Monster或未配置不匹配男女条件。持有者自身性别不限制效果。减伤在 `getDamageRate` 汇总及伤害公式、防御/弱点盾、伤害上限之后乘算，再进入保护和扣血流程；双方分别持有且条件同时满足时，各自的 `sexDamageRate` 相乘，默认0.5×0.5=0.25。物理、魔法、普攻及其他经过 `onHurt` 的伤害均适用，HP费用不受影响；保护分担不重复触发这两个效果，最终扣血统一向下取整并通知客户端。

`sexDamageRate` 表示性别条件满足后的剩余伤害倍率，仅上述两个特殊类使用，有限数范围[0,1]，省略默认0.5。填0.3表示保留30%伤害（减伤70%），0完全抵消，1保持原伤害。配置在Buff表的独立列，不填在attr/attack/final中；静态合法性在 `checkBuffData` 中集中校验，由 `initBuffs` 调用。

怜香惜玉固定监听来源单位的 `beforeDamage(unit, ctx, defender, pending)`，楚楚可怜固定监听受击者的 `beforeHurt(unit, ctx, attacker, pending)`，忽略 `event` 配置；仅性别匹配且伤害大于0、未取消时消耗一次 `times`，最后一次仍减伤。`times: 0` 不按次数到期，持续时间、驱散、替换及死亡清理复用通用 Buff 规则。

`beforeDamage` 是带 ctx 的单位事件，在防御/盾及限伤后、受击者 `beforeHurt` 前发出，首项 unit 为来源单位，后续参数为受击者及可修改的 pending。保护分担不再次发出；普通次数 Buff 也可配置 `event: 'beforeDamage'`。

### 字段字典

| 字段 | 含义 | 缺省与边界 |
| --- | --- | --- |
| `class` | 特殊实现类名 | buqu/relife/taunt/reflect/rest/protect/trap/damageByUse/lianxiangxiyu/chuchukelian；省略或未知名称走普通 FightBuff |
| `sexDamageRate` | 性别条件满足后的剩余伤害倍率 | 仅lianxiangxiyu/chuchukelian读取；有限数[0,1]，缺省0.5；0完全抵消，1不减伤；与另一方同类效果乘算，不参与getDamageRate加法 |
| `relifeRatio` | 自动复活的最大生命恢复比例 | 仅 relife 使用；数值 (0, 1]，缺省 0.2 |
| `reflectMagicOnly` | 反射只转移魔法伤害 | 仅 reflect 使用；缺省 true，false 时也转移物理伤害；治疗转移不受影响 |
| `damageUse` | 出手次数增伤配置 | 仅damageByUse使用；省略为协战每次+0.05伤害倍率，最多+0.5，当前这次也计入；只增强同类型攻击 |
| `damageUse.type` | 统计并增强的出手类型 | 缺省support；可用SkillUseType中的normal/support/fback/next/combo/kill/spread/trap，其他类型不受影响 |
| `damageUse.rate` | 每次增加的伤害倍率 | 非负有限数，缺省0.05，显式0有效；与hurtP、生克、暴击等最终比例参数相加，不是再乘1.05 |
| `damageUse.max` | 累计加成上限 | 非负有限数，缺省0.5；显式0表示无加成，不是无限 |
| `overlap` | 同 ID 重复添加规则 | NOT=0、REPLACE=1、RELPACE_BYPOWER=2；类型必填 |
| `turnType` | 持续时间/周期边界 | 缺省 thisTurn=0，inputTurn=1，afterTurn=2 |
| `lastTurn` | 对应边界持续次数 | 必填；正数最后一次生效后移除，0 不按回合到期，不是秒数 |
| `times` | 事件次数 | 类型必填；普通 Buff 运行时缺省按 0；正数用完移除，0 不限次数；特殊类可能覆盖 |
| `event` | 普通次数 Buff 的计次事件 | 类型必填；需带 ctx；嘲讽固定 taunt、trap 固定 beforeAttack，忽略此字段 |
| `priorType` | beforeHurt结算阶段 | BuffPriorTypeEnum：Transfer=0转移、Reduce=1减伤、Share=2分担、Survive=3保命；普通event=beforeHurt必填；reflect/chuchukelian/protect/buqu可省略使用固定阶段，显式值必须相同；其他事件不分阶段 |
| `prior` | 事件监听优先级 | 有限数，小的先执行，同级按注册顺序；beforeHurt仅在同priorType内比较，不能跨阶段；普通/反射缺省0，保护500，不屈/自动复活1000 |
| `func` | 周期效果 | heal/poison；省略不执行周期数值效果 |
| `skill` | 周期效果或陷阱引用的技能 ID | 需要已注册的有效技能；周期效果读取技能原始配置；trap 合并持有者当前物理/魔法 base 与 final，只结算单次攻击及附加 Buff，不走技能链，不要求已学，不收费用/CD；缺省无引用效果 |
| `skillLevel` | 周期效果或陷阱引用技能等级 | 缺省 0；不是 Buff 自身等级 |
| `notRemove` | 禁止外部驱散 | 缺省 false；自然到期、次数耗尽与死亡清理不由此字段拦截 |
| `dieNotRemove` | 死亡保留 | 缺省 false；自动复活 Buff 需 true 才能继续收到 die 事件 |
| `notDisplay` | 不进入单位 Buff 展示列表 | 缺省 false；隐藏不影响效果结算 |
| `power` | Buff 自身驱散强度 | 当前缺省 0，显式 0 有效；不继承施加技能 power |

### 特殊类及配置字段

| class | 参数 | 行为要点 |
| --- | --- | --- |
| `buqu` | 无专用字段 | 致死伤害改为留下 1 血，每场每单位一次；固定监听 beforeHurt，通常排在伤害修正链后面 |
| `relife` | `relifeRatio`，缺省 0.2 | 真实死亡后等完整action结束自动复活，每个实例一次，重新附加可再复活；dieNotRemove必须true，怪物、战士、普通及临时宠物还需dieStay=true |
| `taunt` | 不读取 | 挂在被嘲讽者身上，施加者成为强制主目标；不是禁止对方行动 |
| `reflect` | `reflectMagicOnly`，缺省 true | 默认转移魔法伤害给攻击者，治疗转给随机存活敌人；false 也转移物理伤害 |
| `rest` | 不读取 | 兼容提供休息状态；新配置直接用 status:["休息"] 即可，持续时间由 turnType/lastTurn 配置 |
| `protect` | 不读取 | 挂在被保护者身上，施加者承担一半合格直接攻击伤害；比例固定，不用参数调节 |
| `trap` | `skill`、`skillLevel`、`times` | 挂在受保护者身上，移动型主目标物理攻击命中前触发；魔法、原地攻击、追击、溅射与陷阱自身不触发。times 为踩中次数，0 不限次数；固定监听 beforeAttack，忽略 event |
| `damageByUse` | `damageUse` | 越战越勇，通过getDamageRate返回min(本场该类型累计次数×rate,max)，默认仅增强协战；忽略event，仅times正数时监听useSkill按匹配类型扣次数，最后一次仍有效 |

不屈每场一次，由单位used计数控制；自动复活每个实例一次，重新添加可再触发，均不是填times=10就可重复触发同一实例。反射在成功转移时扣 times；保护当前按持续时间移除，不使用普通次数消耗流程。特殊类的 event/prior 行为应按类说明配置，不能只套普通 Buff 的计次规则。

陷阱通过普通技能配置布置：`func: 'nohurt'`、`sel.target: self`、`nomove: 1`、`addBuff: [[陷阱BuffID, 等级, 1]]`。陷阱 Buff 配置 `class: 'trap'`、`skill`、`skillLevel`，一次性陷阱填 `times: 1`，持续时间沿用 `lastTurn/turnType`。可用触发技能的 `addBuff` 给踩中者添加 `status: ['缠绕']` 的 Buff。

是否踩中取决于来袭技能的 `incoming.isMove()`，表示这次攻击需要跑过来，不是检查攻击者此刻能否移动或攻击。只要陷阱实例仍有效，触发和伤害不依赖持有者存活、攻击或移动能力；触发技能也不要求配置为原地技能。死亡清理仍遵守 `dieNotRemove`：默认死亡移除，配置 true 才保留陷阱，不能把死亡时已经移除的实例继续使用。

`beforeAttack(unit, ctx, attacker, skill, startAttack)` 在需要移动的主目标物理攻击发动后、命中判定前同步发出。陷阱先调用 `startAttack()` 发原攻击的 `skill` 消息（同次自动去重），再发 `['buffTrigger', 持有者UID, BuffID, 'trap', 踩中者UID]` 及陷阱技能伤害/状态。因此客户端先看见出手，再看见踩陷阱；若踩中后死亡、不能攻击或不能移动，原攻击中断，不产生原攻击伤害。否则继续原命中及伤害结算。未发动的原技能不踩陷阱；攻击未命中仍可能踩中，陷阱技能自身的发动概率与命中照常计算，踩中即消耗一次。

`hp(unit, ctx, source, previousHp, currentHp)` 表达真实生命变化，受伤、保护分担、治疗和生命费用都会通知。生命费用的 source 为本人，在整笔费用及消息完成后通知，不触发 beforeHurt/hurt；零费用、预检或支付失败不通知。普通受伤另发 hurt，保护分担仍不发 hurt。因此血线机制监听 hp，按受伤次数触发的机制监听 hurt，不把生命费用算成受伤。

`useSkill(unit, ctx, skill, type, skillCount, typeCount)` 表达技能实际发动，在计数更新后、命中和效果前发出。后两项是本场该技能ID及该出手类型的累计次数，包含当前这次；类型见 [技能使用次数](./技能配置.md#单位技能使用次数)。例如越战越勇Buff可读取 `unit.getSkillTypeUseCount('support')` 或 `unit.getSkillTypeUseCount('fback')`；只统计某技能则读 `unit.getSkillUseCount(id)`。群攻/溅射每次施放只发一次事件，发动失败不发，未命中仍发；普通次数Buff也可用 `event: 'useSkill'` 按发动次数消耗。

越战越勇可配置 `class: 'damageByUse', damageUse: { type: 'support', rate: 0.05, max: 0.5 }`，省略damageUse也使用这组默认值；其余基础Buff字段照常填写，持续增益通常填times:0。第一次协战加0.05，第十次达到+0.5；普通攻击、反击和协战后的连击/溅射不继承该加成。伤害倍率与原技能倍率相加，例如原0.4变为0.45，再按原伤害公式处理。发动失败不计，未命中计入次数。移除或死亡清理后不再增强；重新添加读取本场历史次数，不从零重新叠层。次数本身不会因Buff消失而重置。

增伤沿用“Buff提供贡献、单位统一汇总”的方式：`buff.getDamageRate(unit, skill, type)` 只返回该Buff的额外倍率，`unit.getBuffDamageRate(skill, type)` 汇总当前Buff。读取不改变技能、计数或配置，重复读取不会累加；Buff移除后自然不参与下一次汇总。普通攻击属性Buff仍走原属性合并，与倍率加成独立生效。

实际发动时先更新单位次数，再收集当前Buff的倍率，然后发送useSkill处理事件和次数到期；因此当前这次享受新次数的加成，次数耗尽的最后一次也保留本次已收集的效果。`recordSkillUse` 返回本次额外倍率，群体/溅射的 `createSkillUse` 入口只收集一次并返回相同结果；伤害计算接收这个值，不把倍率累加进技能对象，不需要reset。常驻times:0的越战越勇不注册监听；times正数时仅监听useSkill消耗次数，并在移除时解绑。

### 覆盖与驱散不是同一个比较

`NOT` 保留旧实例；`REPLACE` 替换旧实例。`RELPACE_BYPOWER` 先比配置 power，再比 Buff 等级：新 Buff 需要更高 power，或者相同 power 下更高等级，才能覆盖；相同 power/等级保留旧实例。

外部驱散只比较移除方 power 是否大于等于 Buff power，不额外比 Buff 等级；`notRemove` 还会禁止它。技能未填 power 时用技能等级，Buff 未填 power 当前用 0。

### 三个时间边界

- `thisTurn`：每个全局回合前。
- `inputTurn`：单位输入边界次数，不能简单等同全局回合数。
- `afterTurn`：每个全局回合后。

同一边界不重复处理；遍历实例快照，期间新增的留到下次，已经删除/替换的旧实例跳过。周期最后一次效果执行后才移除。

保护通常 afterTurn + lastTurn=1，本回合末消失；施放后强制休息下一回合通常 afterTurn + lastTurn=2。afterTurn 处理过程中新增的 Buff 从后续边界开始计，不在当前遍历里立即消耗。

### 事件配置

普通次数 Buff 使用 `(unit, ctx, ...args)` 的上下文事件，如 beforeDamage、beforeHurt、beforeHeal、hurt、heal、hp、die、relife、break、afterTurn、addBuff、removeBuff。`attr/speed` 是普通属性事件，不带同样的 ctx 参数，不适合普通次数 Buff。

### 伤害事件的职责与顺序

`beforeDamage` 和 `beforeHurt` 分别触发攻击方与防守方身上的 Buff。“攻击方”指本次伤害来源，“防守方”指本次受击者，并非阵营编号0和1，也不限定为最初释放技能的人。

| 事件 | 发出者与完整参数 | 职责 | 排序规则 |
| --- | --- | --- | --- |
| beforeDamage | 来源单位发出，`(attacker, ctx, defender, pending)` | 处理来源自身的伤害效果，例如怜香惜玉读取受击者性别并调整输出伤害 | 先prior后注册顺序，不使用priorType |
| beforeHurt | 受击单位发出，`(defender, ctx, attacker, pending)` | 处理受击者自身的反射、减伤、保护及不屈，例如楚楚可怜读取来源性别 | 先priorType阶段，再同阶段prior，最后注册顺序 |

普通攻击和伤害技能的完整顺序：

```text
来源单位汇总 getBuffDamageRate(skill, type)，提供公式中相加的额外倍率
→ 伤害公式及招架减伤
→ 防御/弱点盾减伤、伤害上限
→ 来源单位 beforeDamage：怜香惜玉等，修改待结算伤害
→ 受击单位 beforeHurt：转移（反射）→ 减伤（楚楚可怜）→ 分担（保护）→ 保命（不屈）
→ 最终取整、上限与可扣生命约束，实际扣血及消息通知
```

因此怜香惜玉在防守方反射之前生效；楚楚可怜在反射之后、保护及不屈之前生效。增伤汇总参与公式加法，性别条件效果在伤害公式和限伤之后按 `sexDamageRate` 独立乘算。

同一次受伤的两个事件共用一个局部 `PendingHurt`，后一监听读取前一监听修改后的damage/cancelled，不在共享ctx中另存一份全局伤害。正常结算完成后才按可扣生命截断，不能先按目标残血截断再做减伤。周期伤害、反伤及反射也通过onHurt进入这两个事件；反射后的来源是反射者，接收者按自己的受伤流程结算。

保护分担（source=share）不重复发beforeDamage，仍进入保护者的beforeHurt；内置反射、性别减伤与再次保护跳过分担伤害，不屈等保命效果仍可处理。HP费用使用独立费用入口，不触发beforeDamage/beforeHurt。详见 [架构流程](./架构与流程.md#伤害结算中的双方事件)。

### 单位事件参数契约

`beforeHurt` 先按 `priorType` 阶段排序，再比较同阶段内的 `prior`，最后按注册顺序执行。阶段固定为：转移（反射）→ 减伤（楚楚可怜）→ 分担（保护）→ 保命（不屈）。不屈只有在减伤及分担之后仍致死才消耗；反射成功取消原目标受伤，后续效果读取cancelled后跳过。怜香惜玉在来源单位的beforeDamage中执行，早于防守方这四阶段。

内置类的阶段集中在 `BuffDatas` 维护：reflect=Transfer、chuchukelian=Reduce、protect=Share、buqu=Survive。表格允许填写同一值以显示含义，填错在 `checkBuffData` 注册校验时报错；省略使用对应固定阶段。普通 `event: 'beforeHurt'` Buff 必须显式填写priorType，不能默认归类。taunt/trap/damageByUse/relife继续忽略event配置，不因无效的event字段要求受伤阶段。

新增Buff的上下文监听统一用基类 `this.bindContextEvent(unit, event, listener, defaultPrior = 0)`，由它取得配置prior并为beforeHurt传入阶段；其他事件不分阶段。新增beforeHurt效果必须明确分类并补组合测试，反过来添加实例也应保持跨阶段顺序。若是新的内置固定阶段特殊类，同步登记固定阶段并校验冲突配置。

宿主直接绑定监听时，接口为 `unit.onContex(event, listener, prior = 0, priorType?)`，beforeHurt必须显式传第四项，例如 `unit.onContex('beforeHurt', listener, 0, BuffPriorTypeEnum.Reduce)`；省略或非法阶段在绑定时拒绝。其他上下文事件仍只按prior排序。普通on观察者与战斗全局观察者仍在单位上下文监听之后通知，不混入阶段排序。底层OrderedEventEmitter增加可选第四参数priorType，未传默认0，原有普通事件用法保持不变。

源码的 `FightUnitEventMap` 是事件名与参数的唯一类型定义；每项JSDoc说明触发时机与修改权限。`FightUnitEvent` 从表的键推导，收发方法根据事件名自动提示并检查参数。`BuffData.event`只接受 `FightUnitContextEvent`，不接受attr/speed；`unit.emit`仅用于普通事件，`unit.emitContext`用于上下文事件，后者按优先级监听、单位普通监听、Fight监听依次转发。

以下参数省略开头的 `unit, ctx`；attr/speed例外，只有unit前缀。

| 事件 | 后续参数 | 时机和用途 |
| --- | --- | --- |
| taunt | buff | 嘲讽先影响选目标，实际诱导通知在完整动作/反应链后发，含未命中/发动失败；查询不发事件 |
| useSkill | skill, type, skillCount, typeCount | 已发动、效果前；次数已含本次，增伤已汇总；失败不发，未命中仍发，群体只发一次 |
| beforeAttack | attacker, skill, startAttack | 移动型主目标物理攻击命中前；可同步调用startAttack提前通知出手，追击/溅射/陷阱自身不发 |
| beforeDamage | defender, pending | 发出者unit为来源，触发来源身上的Buff；防御/盾及限伤后、受击者beforeHurt前，按prior排序；可修改pending，保护分担不重复发出 |
| beforeHurt | attacker, pending | 发出者unit为受击者，触发受击者身上的Buff；来源beforeDamage后、扣血前，按priorType分阶段；可修改pending.damage及cancelled |
| beforeHeal | healer, pending | 治疗前；可修改pending.heal及cancelled |
| break | attacker, allBroken | 盾正数变0时；allBroken为此刻全破盾快照 |
| hp | source, previous, current | 实际HP已变化，先于hurt/heal；含分担、费用和治疗 |
| hurt | attacker, damage, pending | 扣血后的通知；damage是实际扣血，pending只读提供来源信息，分担不发 |
| heal | healer, why, amount | 治疗完成后；amount是取整后的申请治疗量，可能含溢出，实际回血读hp事件 |
| die | attacker, why | 已标记死亡并清理死亡Buff，自动复活仍等完整动作结束 |
| relife | healer, why | 已解除死亡标记，复活回血尚未结算 |
| addBuff | attacker, why, buff | 新实例已加入并绑定；初始化无ctx时不发 |
| removeBuff | attacker, why, buff | 实例已移除并解绑，buff是旧实例 |
| attr | 无ctx、无其他参数 | 属性已重算；普通事件，只传unit |
| speed | 无ctx，后续speed | 速度变化，传新速度；普通事件 |
| dismiss | operator | 已离场并解绑内部监听，不发die |
| afterTurn | turn | 单位回合后Buff处理完成；同一边界不重复 |

特殊Buff可直接引用对应事件的完整参数元组，变量类型自动推导：

```ts
override func: UnitContextEventFunc<'beforeHurt'>;

override onEvent(...[unit, ctx, attacker, pending]: UnitEventArgs<'beforeHurt'>) {
	pending.damage *= 0.8;
}
```

`UnitEventArgs<E>`包括unit及事件的全部参数，`UnitContextEventFunc<E>`用于保存回调引用；忽略不用的尾部参数是允许的。错绑事件、错误参数数量或类型会在编译时报错。`hurt`的pending在类型上只读，beforeHurt/beforeHeal的pending允许修改；这不代表运行时深冻结。泛型省略时代表通用监听，特殊处理器应显式指定事件名。

有序发射器可用第二个泛型参数提供参数表：`OrderedEventEmitter<'change', { change: [value: number] }>`；单位的contextEmitter已绑定完整事件表。底层异构监听存储仍有类型擦除，业务收发和特殊Buff处理器不能依赖它绕过公开契约。

`dismiss(unit, ctx, operator)`是永久离场事件，单位已从战斗列表移除并解绑Buff和行为监听，不触发die或removeBuff。此时Buff已停止监听，不用它配置离场单位自身的次数消耗；宿主可监听战斗级事件处理离场。

`break` 仅在盾正数变为 0 时发出，附带该瞬间全体破盾快照；直接击杀未破盾的单位不算 break。`hp` 只表达实际生命变化，包含保护分担与截断后的治疗；分担不发普通 hurt 事件。

## PassiveData 自身字段

以下字段之外，PassiveData 还继承上面的全部 StaticData 字段。

| 字段 | 含义 | 缺省与边界 |
| --- | --- | --- |
| `action` | 被动表现字符串或只读候选数组 | 可省略；display的武功/内功/轻功引用，角色专属优先；支持$N/$n/$w/$l、{技能}/{被动}/{减伤}/{减伤前}/{减伤后}，不参与属性和结算 |
| `addbuff` | 初始化给自身添加的 Buff | `[Buff ID, Buff等级][]`；可省略；等级不自动取被动等级，保留小写命名 |
| `attackSkill` | 初始化装配替代普攻 | 缺省不变，0 卸下；只装配不学习、不改技能等级 |
| `fbackSkill` | 初始化装配反击 | 缺省不变；当前此入口忽略 0，模板显式装配仍可用 0 卸下 |
| `supportSkill` | 初始化装配协战 | 缺省不变，0卸下；必须是已注册的normal技能（func省略同normal），否则装配时断言失败；不自动学习，未学时不参与协战 |
| `ultimateSkill` | 初始化装配破盾大招 | 缺省不变，0 卸下；由自身破盾后自动触发 |

初始化可能早于绑定 fight，不能依赖已有战斗上下文。已有单位追加被动后会重算属性。被动附加的 Buff 是否死亡保留、可驱散与显示，由该 BuffData 决定，不由“来源是被动”自动推导。

## 保护、反射与表现

保护只分担 `source=skill` 且未禁止保护的直接伤害，不分担 Buff、反伤、反射和已经分担的伤害。双方受伤消息连续发出，保护者不继续展开受伤反击/反弹等逻辑；吸血、反伤按目标分担后的实际扣血算。

为了场面清楚，建议群攻/溅射填 nosupport/noprotect，协战链填 nofback/nodback；这是数据建议，不是新增加的硬规则。

验证目录：[Buff测试](../../tests/core/buff/)、[不屈](../../src/fight/Buffs/Class/BuffBuqu.ts)、[自动复活](../../src/fight/Buffs/Class/BuffRelife.ts)、[保护](../../tests/core/buff/test_protect.ts)。

## 嘲讽的回合与次数

`class: "taunt"` 挂在被嘲讽者身上。`lastTurn: 2, times: 0` 为回合型；`lastTurn: 0, times: 2` 为两次型；两者同时为正则任一先耗尽即移除。

次数型固定监听 `taunt(unit, ctx, selectedBuff)`，忽略 `event`。只在实际受该实例约束的主动单体行动及其技能/反应链执行完后扣一次；最后一次完整保留目标约束和属性效果。未命中或发动失败仍消耗，预检、查询、费用不足、跳过行动、群体/友方/自身技能不消耗。石化等使来源不符合 canTarget 时不诱导也不扣次，回合型时长继续流逝。多个嘲讽只扣当次实际选中的实例。

可见 Buff 展示为 `[id, level, start, lastTurn, times]`，次数通过 `["buffTimes", unitId, buffId, remaining]` 增量更新，最后一次先通知0再移除；`notDisplay` 不展示也不发送次数消息。普通事件次数 Buff、反射、不屈与自动复活使用同一计次同步方法。

单位共用计数：getUsed(key)未记录返回0，addUsed(key,num=1)默认加1；换到新Fight时清空，同场死亡/复活/驱散/替换和重启循环不清空。不屈使用buqu键，不同ID的不屈也共用本场机会。自动复活不写入该计数，消耗的是自身实例。

单位汇总增伤入口改为getBuffDamageRate(skill,type)，Buff自身仍实现getDamageRate(unit,skill,type)。次数增伤保留最后一次加成，事件后消耗times并解绑、移除；缺省damageUse仍为support、rate=0.05、max=0.5。
