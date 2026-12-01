import type { fightMsg, FightUnit } from '../../src';

/** 比较独立战斗的确定性时按首次出现顺序统一UID，不改变数据ID、行动ID、目标关系或任何结算数值。 */
export function normalizeFightUids(
	messages: fightMsg[],
	units: readonly Pick<FightUnit, 'uid'>[] = [],
): fightMsg[] {
	const ids = new Map<number, number>();
	const uid = (value: number) => {
		if (!ids.has(value)) ids.set(value, ids.size + 1);

		return ids.get(value);
	};
	for (const unit of units) uid(unit.uid);

	const snapshot = (value: any): any => {
		if (Array.isArray(value)) return value.map(snapshot);

		if (value && typeof value === 'object') {
			return Object.fromEntries(
				Object.entries(value).map(([key, entry]) => [
					key,
					key === 'uid' ? uid(entry as number) : snapshot(entry),
				]),
			);
		}

		return value;
	};
	return messages.map((original) => {
		const msg = structuredClone(original);
		const pairAt2 = ['skill', 'hurt', 'heal', 'addBuff', 'removeBuff'];
		const pairAt1 = ['dismiss', 'protect', 'skillFailed', 'mitigate', 'aiAttack'];
		if (pairAt2.includes(msg[0])) {
			msg[2] = uid(msg[2]);
			msg[3] = uid(msg[3]);
		} else if (pairAt1.includes(msg[0])) {
			msg[1] = uid(msg[1]);
			msg[2] = uid(msg[2]);
		} else if (
			[
				'actor',
				'defend',
				'die',
				'relife',
				'skipAction',
				'skipSkill',
				'shield',
				'weakness',
				'skillCd',
				'addPoint',
				'costHp',
				'costMp',
				'costSp',
				'costJp',
				'runaway',
				'buffTrigger',
				'buffTimes',
				'aiHp',
			].includes(msg[0])
		) {
			msg[1] = uid(msg[1]);
			if (msg[0] === 'buffTrigger' && typeof msg[4] === 'number') msg[4] = uid(msg[4]);
		} else if (msg[0] === 'side') {
			msg[2] = snapshot(msg[2]);
		} else if (msg[0] === 'summon') {
			msg[1] = uid(msg[1]);
			msg[3] = snapshot(msg[3]);
		} else if (msg[0] === 'spread') {
			msg[1] = msg[1].map(uid);
		} else if (msg[0] === 'sort' || msg[0] === 'sortNext') {
			msg[1] = msg[1].map(uid);
			for (let i = 2; i < msg.length; i++) msg[i] = snapshot(msg[i]);
		}

		return msg;
	});
}

/** 独立战报比较保留每个单位的对应关系，只规范展示中的战斗UID。 */
export function normalizeUnitText(text: string): string {
	const ids = new Map<string, number>();
	return text.replace(/（#(\d+)）/g, (_, id: string) => {
		if (!ids.has(id)) ids.set(id, ids.size + 1);

		return '（#' + ids.get(id) + '）';
	});
}
