# 序言
这是是我的原始跟AI的对话，后来发现需要把重要的记录下来。

## 11.20
1. mud
首先display里有一个 character, 客户端拿到他可以找到人物描述表比如 xlsCharacter
xlsCharacter{
    武功: "绝顶","高手","普通","菜鸟",
    sex: "男","女",
    年纪: "少年",'青年','中年','老年',
    相貌："英俊","普通","丑陋",
    兵器："刀",""剑","棍","枪",""...
    门派："华山","武当","少林","逍遥",""...
}

xls文本库 {
    绝顶+男+少年+英俊+刀: {
        出手文本: 
        受伤文本:
        死亡文本: ...
    },
    ...
    菜鸟+女+中年+英俊+剑: {
        出手文本: 
        受伤文本:
        死亡文本: ...
    },
    //charater专属
    character: {
        
    }
}

同时还存在一个 xlsSkillDesc
xlsSkillDesc表{
    101:{
        出手文本: 
        受伤文本:
        死亡文本: ...
    }
    ...
}
两者综合优先得到结果。

## 11.21
发技能消耗的几种方式
1. 魔法(mp)
传统方式，扣固定点，吃药增加。

2. 怒气(sp) -- 跟1配合，用于发大招
初始为0 
怒气一般在受伤的时候增加，但是对于后排和辅助就难办了，所以伤害和heal的时候也增加。
增加的点数为 hurted * 比率（略高）， (hurt or heal) * 比率2（略低）

3. 集气（烟雨江湖）-- 替换掉mp
初始为0 
每个单位行动一次，所有人的集气增加一次。
但增加的点数根据内功强度有提升

还有，烟雨江湖的做法是行动条的单位行动一次后+集气，你插入的skill并不增加集气

4. 体力(hp)
很特殊的武功，以伤换伤，一般要求体力在50%以上才能发。

也就是人物有3个条
hp / mp / sp
或者
hp / 集气 / sp

我建议做4个槽，都放进来，你只用3个槽，只显示3个槽是你的事情
集气叫做 jp (跟 hp,sp,mp 一样2个字)
FightUnit里需要 jpAdd = 1(每次集气增加)

# 11.30
XlsUnitData 的 grade和diff允许浮动，比如:
grade=[50,54], 或者直接填52
diff=[1,3]
那么随机一个grade，比如grade=52
那么取出xls=attr.find(50); return xls + 2*(xls.levelXls)
因为一般增长都是线性的，足够了；特殊的自己再填。

unitIds 改为 unitAttrs， 
为了简化配置做以下调整：
比如 fmud ASide, BSide
ASide跟之前一样
如果BSide是monster 那么就算出ASide的AvageGrade,MaxGrade;
createMonsterByGrade(BSide, param:{avg:44, max:48}) 
此时对于UnitData，如果gradeType=avg 使用传入的param.avg，而不用xls.grade了


# 12.3
## 录像
录像的作用一是玩家间pk要看，二是gm看，检测玩家是否作弊。
录像最简单的思路，就是继续下来所有bcMsg即可。
存储用文件的形式存在 ./record 下
FightData 添加一个autoRecord字段，是否自动记录录像
比如fight.xlsid = 351 => f351_1.json, f351_2.json... 依次存储

但是因为协议可能会改变，可能需要记录全局的版本号，写在文件最前面里

fightMud
列表 rlist 351 => f351_1.json, f351_2.json...
可以看录像，record[r] 351 1 => f351_1.json
fightMud拿到文件，需要先根据版本号upgrade(), 再播放。

- 首通记录n -- xlsFight添加自动，Top:number
   记录最先通关的几个人，只记录win的前n个人。
   记录在 ./record/top/f351_1.json, f351_2.json
   361 Top = 3
   362 Top = 5
   
toplist 351 => f351_1.json, f351_2.json...
toprecord 351 1 => ./record/top/f351_1.json