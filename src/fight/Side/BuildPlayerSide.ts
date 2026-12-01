import { strict as assert } from 'node:assert';
import { clone } from '../../public/Utilts';
import { getZhenData } from '../Datas/ZhenDatas';
import { checkAIData } from '../Datas/AIDatas';
import { selectSummonPos } from '../Map/SummonPos';
import { FightUnit } from '../Unit/FightUnit';
import { FightUnitUser } from '../Unit/FightUnitUser';
import { FightUnitSummon } from '../Unit/FightUnitSummon';
import { FightUnitSoldier } from '../Unit/FightUnitSoldier';
import { applyUnitTemplate } from '../Unit/ApplyUnitTemplate';
import { FightAttr } from '../FightAttr';
import { createSideFormation, getFormationPassives } from './SideFormation';
import type { FightSide } from './FightSide';
import type { PlayerData, PlayerUnitData } from './PlayerSide';

/** 两个玩家建队入口共用的数据合法性检查；队伍模式忽略单人战士配置。 */
export function checkPlayerData(players: readonly PlayerData[], team: boolean) {
	assert.ok(Array.isArray(players) && players.length > 0, 'Player team must not be empty');
	const records: readonly PlayerData[] = players;
	for (const player of records) {
		assert.ok(player?.attr, 'Player attr is required');
		const summons = player.summons ?? [];
		const soldiers = team ? [] : (player.soliders ?? []);
		for (const inventory of [summons, soldiers]) {
			assert.equal(
				new Set(inventory.map((data) => data.id)).size,
				inventory.length,
				'Owned data IDs must not repeat within one inventory',
			);
		}
		for (const data of [player.attr, ...summons, ...soldiers]) {
			assert.ok(
				Number.isSafeInteger(data.id) && data.id >= 0,
				'Player data ID must be a nonnegative safe integer',
			);
			assert.ok(
				Number.isFinite(data.attr?.point?.hpMax) &&
					data.attr.point.hpMax > 0 &&
					Number.isFinite(data.attr.point.hp) &&
					data.attr.point.hp >= 0 &&
					data.attr.point.hp <= data.attr.point.hpMax,
				'Invalid player HP',
			);
			const mp = data.attr.point.mp ?? 0;
			const mpMax = data.attr.point.mpMax ?? mp;
			assert.ok(
				Number.isFinite(mp) && mp >= 0 && Number.isFinite(mpMax) && mpMax >= mp,
				'Invalid player MP',
			);
			assert.ok(
				Number.isSafeInteger(data.attr.grade ?? 0) && (data.attr.grade ?? 0) >= 0,
				'Invalid player grade',
			);
			if (data.ai) checkAIData(data.ai);
		}

		if (player.fightSummon !== undefined) {
			assert.ok(
				summons.some((data) => data.id === player.fightSummon),
				`Unknown owned summon: ${player.fightSummon}`,
			);
		}
		if (!team) {
			const ids = player.fightSoldiers ?? [];
			assert.equal(new Set(ids).size, ids.length, 'Repeated owned soldier');
			for (const id of ids)
				assert.ok(
					soldiers.some((data) => data.id === id),
					`Unknown owned soldier: ${id}`,
				);
		}
	}
}

/** 单人/组队只在出战战士与主阵位列表上有差异，单位装配和自有宠物处理共用。 */
export function buildPlayerSide(
	side: FightSide,
	inputs: readonly PlayerData[],
	team: boolean,
	formation: { zhen?: number; zhenPos?: readonly number[] },
	random?: () => number,
) {
	checkPlayerData(inputs, team);
	const players = clone(inputs);
	const leader = players[0];
	const zhen = getZhenData(formation.zhen);
	const count = team ? players.length : 1 + (leader.fightSoldiers?.length ?? 0);
	const { map, positions, slots, reserved } = createSideFormation(zhen, count, formation.zhenPos);
	side.mapsize = [map.nx, map.ny];
	const occupied = new Set<number>();
	const owners: { owner: FightUnitUser; data: PlayerData }[] = [];
	const create = (
		data: PlayerUnitData,
		type: 'user' | 'soldier' | 'summon',
		slot?: number,
	): FightUnit => {
		const attr = Object.assign(new FightAttr(), clone(data.attr));
		const Unit = { user: FightUnitUser, soldier: FightUnitSoldier, summon: FightUnitSummon }[
			type
		];
		const unit = new Unit(data.id, attr, data);
		applyUnitTemplate(unit, {
			...data,
			attr,
			passiveSkills: getFormationPassives(zhen, slot, data.passiveSkills),
		});
		if (data.ai) unit.setAI(data.ai);

		if (unit.attrDirty) unit.calcAttr();

		if (attr.point.hp === 0) unit.die();

		return unit;
	};
	const place = (unit: FightUnit, pos: number) => {
		assert.ok(!occupied.has(pos), 'Occupied player position');
		occupied.add(pos);
		unit.setPos(pos);
		side.units.push(unit);
	};
	for (const [index, data] of players.entries()) {
		const owner = create(data.attr, 'user', slots[index]) as FightUnitUser;
		place(owner, positions[index]);
		owners.push({ owner, data });
	}
	if (!team) {
		const owner = owners[0].owner;
		for (const [index, id] of (leader.fightSoldiers ?? []).entries()) {
			const data = leader.soliders.find((value) => value.id === id);
			const make = () => {
				const unit = create(data, 'soldier', slots[index + 1]) as FightUnitSoldier;
				unit.user = owner.uid;
				return unit;
			};
			place(make(), positions[index + 1]);
			owner.soldiers.set(id, make);
		}
	}
	for (const { owner, data } of owners) {
		for (const pet of data.summons ?? []) {
			const make = () => {
				const unit = create(pet, 'summon') as FightUnitSummon;
				unit.user = owner.uid;
				return unit;
			};
			if (pet.id === data.fightSummon) {
				const pos = selectSummonPos(
					owner.pos,
					map,
					occupied,
					reserved,
					random ??
						(() =>
							assert.fail('A fight random source is required for summon placement')),
				);
				place(make(), pos);
			} else owner.summons.set(pet.id, make);
		}
	}
}
