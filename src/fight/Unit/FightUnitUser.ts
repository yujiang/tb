import { FightContex } from '../Fight';
import { SkillCost } from '../struct';
import type { FightUnitTempSummon } from './FightUnitTempSummon';
import { FightUnit, UnitType } from './FightUnit';
import { getFightGlobalData } from '../Datas/FightGlobalData';
import { FightUnitSummon } from './FightUnitSummon';
import { FightUnitSoldier } from './FightUnitSoldier';

export class FightUnitCost extends FightUnit {
	userGameId = 0; // 跟game的userId对应

	override canCost(cost: SkillCost) {
		const point = this.attr.point;
		if (cost.hp && point.hp <= cost.hp) {
			this.hintClient('生命不足，无法支付技能消耗');
			return false;
		}

		if (cost.mp && point.mp < cost.mp) {
			this.hintClient('法力不足，无法支付技能消耗');
			return false;
		}

		if (cost.sp && (point.sp ?? 0) < cost.sp) {
			this.hintClient('怒气不足，无法支付技能消耗');
			return false;
		}

		if (this.fight?.globalData.jiqi && cost.jp && (point.jp ?? 0) < cost.jp) {
			this.hintClient('集气不足，无法支付技能消耗');
			return false;
		}

		return true;
	}

	costSkill(cost: SkillCost, ctx: FightContex) {
		if (!this.canCost(cost)) return false;

		const point = this.attr.point;
		const previousHp = point.hp;
		if (cost.hp) {
			point.hp -= cost.hp;
			ctx.msgs.push(['costHp', this.uid, cost.hp, point.hp]);
		}
		if (cost.mp) {
			point.mp -= cost.mp;
			ctx.msgs.push(['costMp', this.uid, cost.mp, point.mp]);
		}
		if (cost.sp) {
			point.sp -= cost.sp;
			ctx.msgs.push(['costSp', this.uid, cost.sp, point.sp]);
		}
		if (ctx.fight.globalData.jiqi && cost.jp) {
			point.jp -= cost.jp;
			ctx.msgs.push(['costJp', this.uid, cost.jp, point.jp]);
		}
		// 先完成整笔扣费，hp监听中重算属性也不会让其他费用写入过期的point对象。
		if (point.hp !== previousHp) {
			this.emitContext('hp', ctx, this, previousHp, point.hp);
		}
		return true;
	}

	// 提示单个客户端，由宿主覆盖发送；不写入战斗广播或简报。
	override hintClient(msg: string) {}
}

export class FightUnitUser extends FightUnitCost {
	override type = UnitType.user;
	/** 本场尚未使用的备用宠物：键为宿主宠物配置ID（0有效），工厂创建全新、存活且UID唯一的实例；成功召唤后删除，初始出战宠物不加入。 */
	readonly summons = new Map<number, () => FightUnitSummon>();
	/** summon表的临时宠物工厂，键为表ID（0有效）；不消耗、不受备用宠物列表限制，原生宿主可自行注册。 */
	readonly tempSummons = new Map<number, () => FightUnitTempSummon>();

	/** 单人组队时为fightSoldiers中的模板登记独立实例工厂；键为soldier表ID，0有效，不是运行UID，不作为普通宠物替换槽。 */
	readonly soldiers = new Map<number, () => FightUnitSoldier>();
}

// 兼容拆分文件之前的公开导入路径。
export { FightUnitSummon } from './FightUnitSummon';
