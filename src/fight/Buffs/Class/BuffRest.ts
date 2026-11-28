// 休息，比如三连击后休息一个回合。
// 兼容旧class:rest配置，将它表达为休息状态；行动判断统一查询状态表。
// 休息无法驱散，应该从行动条删去。

import { FightBuff } from '../FightBuff';

export class BuffRest extends FightBuff {
	override inStatus(status: string): boolean {
		return status === '休息' || super.inStatus(status);
	}
}
