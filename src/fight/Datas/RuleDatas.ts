import type { DeepReadonly } from '../../public/DeepReadonly';
import { strict as assert } from 'node:assert';
import { InsertActionPos } from '../struct';
import type { IdLevel, XlsData } from '../struct';

export interface HpAxisLine {
	/** 血线比例，有限数(0,1]；当前hp/hpMax <= 此值时触发，包括初始生命已在血线以下；配置必须按hp严格递减；一次跨多条血线直接进入最深阶段，跳过中间阶段，回血不回退。 */
	hp: number;
	/** 阶段Buff的[已注册BuffID, 等级]，必填二元组；ID为正安全整数，等级为非负安全整数，0级有效。触发时先强制移除本规则上一阶段的Buff，再添加本项，不累计旧阶段效果。 */
	buff: IdLevel;
}

// 模板只放配置，每次生成怪物都创建新规则实例，不共享计数、阶段或监听。
export interface RuleData extends XlsData {
	/** 规则类型，必填字符串；内置hp血轴、turn回合轴、hurt受伤轴、shieldAdd破盾后增加回满层数；未知类型工厂报错，字段统一平铺便于XLS配置。 */
	type: string;
	/** 规则执行顺序，有限数，缺省0；小的先执行，同级按添加顺序；不是事件监听器的 prior。 */
	prior?: number;
	/** hp必填的血线列表，允许空数组；每项含hp比例(0,1]与buff:[已注册BuffID,等级]，hp必须严格递减，乱序/重复报错；跨多线直接进入最深阶段，跳过中间Buff和消息；先强制移除实际旧阶段Buff再添加最终Buff，回血不回退；其他规则忽略。 */
	lines?: HpAxisLine[];
	/** turn必填的全局回合间隔，正安全整数，无缺省值；hurt/hp忽略。 */
	everyTurn?: number;
	/** hurt必填的有效直接受伤次数阈值，正安全整数，无缺省值；turn/hp忽略。 */
	everyHurt?: number;
	/** turn必填、hurt可选的已学技能ID，正安全整数；hurt缺省普攻/装配普攻；指定技能统一按普通技能校验、收费和启动冷却（费用/CD留空则不消耗），turn/hurt均禁止使用独立大招槽；hp忽略。 */
	skill?: number;
	/** turn的固定行动插入位置；支持first/last/random/afterSelf；显式配置时优先于speedRate，省略时按speedRate排序；同步客户端行动条，hp/hurt忽略。 */
	pos?: InsertActionPos;
	/** turn的插入回合开关；省略/false插入触发时的本回合，true插入下回合已排定队列，pos/speedRate均作用于所选队列；周期仍按当前全局回合判断，每个触发回合最多安排一次，执行时复验技能资格；其他规则忽略。 */
	nextTurn?: boolean;
	/** turn的行动速度倍率，非负有限数，缺省1，0有效；仅pos省略时使用，按当前getSpeedOrder()×倍率排序，速度变化重排剩余行动；不修改单位速度，不推进额外输入或集气；hp/hurt忽略。 */
	speedRate?: number;
	/** shieldAdd规则必填，每次破盾增加的上限层数，新的上限为初始盾层数加上此值乘破盾次数，正安全整数，无缺省值；其他规则忽略。 */
	shieldAdd?: number;
};

/** 校验单条规则配置；表格及怪物内嵌规则共用此入口，不创建规则实例。 */
export function checkRuleData(xls: DeepReadonly<RuleData>) {
	switch (xls.type) {
		case 'hp': {
			assert.ok(Array.isArray(xls.lines), 'lines must be an array');
			for (const [index, line] of xls.lines.entries()) {
				assert.ok(Number.isFinite(line.hp) && line.hp > 0 && line.hp <= 1, 'hp must be in (0, 1]');
				if (index > 0) {
					assert.ok(xls.lines[index - 1].hp > line.hp, 'hp lines must be strictly descending');
				}
				assert.ok(
					Array.isArray(line.buff) &&
						line.buff.length === 2 &&
						Number.isSafeInteger(line.buff[0]) &&
						line.buff[0] > 0 &&
						Number.isSafeInteger(line.buff[1]) &&
						line.buff[1] >= 0,
					'buff must contain a positive ID and nonnegative level',
				);
			}
			break;
		}
		case 'turn': {
			const { everyTurn, skill } = xls;
			const pos = xls.pos;
			const speedRate = xls.speedRate ?? 1;
			assert.ok(
				Number.isSafeInteger(everyTurn) && everyTurn > 0,
				'everyTurn must be a positive safe integer',
			);
			assert.ok(Number.isSafeInteger(skill) && skill > 0, 'skill must be a positive safe integer');
			if (pos === undefined) {
				assert.ok(
					Number.isFinite(speedRate) && speedRate >= 0,
					'speedRate must be finite and nonnegative',
				);
			} else {
				assert.ok(
					[
						InsertActionPos.first,
						InsertActionPos.last,
						InsertActionPos.random,
						InsertActionPos.afterSelf,
					].includes(pos),
					'Invalid insertion position',
				);
			}
			break;
		}
		case 'hurt': {
			assert.ok(
				Number.isSafeInteger(xls.everyHurt) && xls.everyHurt > 0,
				'everyHurt must be a positive safe integer',
			);
			if (xls.skill !== undefined) {
				assert.ok(
					Number.isSafeInteger(xls.skill) && xls.skill > 0,
					'skill must be a positive safe integer',
				);
			}
			break;
		}
		case 'shieldAdd': {
			assert.ok(
				Number.isSafeInteger(xls.shieldAdd) && xls.shieldAdd > 0,
				'shieldAdd must be a positive safe integer',
			);
			break;
		}
	}
}

/** 校验整张规则表；规则定义由表格集合或怪物模板持有，不另建共享注册表。 */
export function checkRules(datas: readonly DeepReadonly<RuleData>[]) {
	for (const data of datas) checkRuleData(data);
}
