import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { fightMsg } from './struct';
import { FightResultEnum } from './struct';
import type { Fight } from './Fight';

/** 全局录像协议版本；修改消息结构时递增，并在upgrade中添加逐版转换。 */
export const FIGHT_RECORD_VERSION = 1;

/** 一场战斗的录像，负责消息快照、协议升级及文件存取。 */
export class FightRecord {
	/** 文件首字段，独立于npm包版本和fight_global表ID，从1开始递增。 */
	version: number;
	/** 战斗表ID，不是运行fid。 */
	fightId: number;
	/** 本次运行战斗ID。 */
	fid: number;
	/** 初始随机种子，仅供审计；播放直接使用广播，不重新结算。 */
	seed: number;
	/** 所用全局配置表ID。 */
	globalId: number;
	/** 当时的地图宽高，未创建地图时为[3,3]。 */
	map: [number, number];
	/** 按bcMsg调用顺序保存各批消息，包含start/side/end；每批为广播时的深拷贝。 */
	messages: fightMsg[][];

	constructor(data: FightRecordData) {
		// 显式按文件顺序赋值，方法在原型上，不参与JSON序列化。
		this.version = data.version;
		this.fightId = data.fightId;
		this.fid = data.fid;
		this.seed = data.seed;
		this.globalId = data.globalId;
		this.map = structuredClone(data.map);
		this.messages = structuredClone(data.messages);
	}

	static create(fight: Fight): FightRecord {
		return new FightRecord({
			version: FIGHT_RECORD_VERSION,
			fightId: fight.xls.id,
			fid: fight.fid,
			seed: fight.seed,
			globalId: fight.globalData.id,
			map: fight.map ? [fight.map.nx, fight.map.ny] : [3, 3],
			messages: [],
		});
	}

	/** 在广播时调用，保存副本；空批次不记录。 */
	append(msgs: fightMsg | fightMsg[]): void {
		if (!msgs?.length) return;

		const batch = typeof msgs[0] === 'string' ? [msgs as fightMsg] : (msgs as fightMsg[]);
		this.messages.push(structuredClone(batch));
	}

	/** 保存到目录并返回文件名；重启后继续编号，独占创建，禁止覆盖。 */
	save(directory = './record'): string {
		return this.saveFile(directory)!;
	}

	/** 是否以正常攻方胜利结束；未结束、失败、平局、超时和逃跑均返回false。 */
	isWin(): boolean {
		const batch = this.messages[this.messages.length - 1];
		const end = batch?.[batch.length - 1];
		return end?.[0] === 'end' && end[1] === FightResultEnum.attack && !end[3];
	}

	/** 保存前N场正常攻方胜利到top子目录，非胜利、逃跑及已满额时不保存。 */
	saveTop(limit: number, directory = './record'): string | undefined {
		const count = FightRecord.integer(limit, 'Top');
		if (!count || !this.isWin()) {
			return;
		}

		return this.saveFile(resolve(directory, 'top'), count);
	}

	private saveFile(directory: string, limit?: number): string | undefined {
		const id = FightRecord.integer(this.fightId, '战斗ID');
		mkdirSync(directory, { recursive: true });
		const files = FightRecord.list(id, directory);
		let sequence = files.length ? FightRecord.sequence(files[files.length - 1]) + 1 : 1;
		const json = JSON.stringify(this);
		for (;;) {
			if (limit !== undefined && sequence > limit) {
				return;
			}

			if (!Number.isSafeInteger(sequence)) throw new Error('录像序号已耗尽');

			const name = 'f' + id + '_' + sequence + '.json';
			try {
				writeFileSync(resolve(directory, name), json, { flag: 'wx', encoding: 'utf8' });
				return name;
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;

				sequence++;
			}
		}
	}

	/** 按战斗表ID和序号读取，先升级与校验，再返回可继续调用save的实例。 */
	static load(fightId: unknown, index: unknown, directory = './record'): FightRecord {
		const id = FightRecord.integer(fightId, '战斗ID');
		const sequence = FightRecord.integer(index, '录像序号');
		if (sequence < 1) throw new Error('录像序号必须大于0');

		const source = JSON.parse(
			readFileSync(resolve(directory, 'f' + id + '_' + sequence + '.json'), 'utf8'),
		);
		const record = FightRecord.upgrade(source);
		if (record.fightId !== id) throw new Error('录像战斗ID不匹配');

		return record;
	}

	/** 列出指定配置的录像文件，按数值序号排序；目录不存在时返回空数组。 */
	static list(fightId: unknown, directory = './record'): string[] {
		const id = FightRecord.integer(fightId, '战斗ID');
		let files: string[];
		try {
			files = readdirSync(directory);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];

			throw error;
		}
		const pattern = new RegExp('^f' + id + '_([1-9][0-9]*)\\.json$');
		return files
			.filter((file) => pattern.test(file))
			.sort((a, b) => FightRecord.sequence(a) - FightRecord.sequence(b));
	}

	private static sequence(file: string): number {
		return Number(file.slice(file.lastIndexOf('_') + 1, -5));
	}

	private static integer(value: unknown, label: string): number {
		if (
			!/^-?\d+$/.test(String(value)) ||
			!Number.isSafeInteger(Number(value)) ||
			Number(value) < 0
		) {
			throw new Error(label + '必须是非负安全整数');
		}

		return Number(value);
	}

	/** 所有回放先走此入口；未来版本必须拒绝，旧版转换在读取消息前逐版执行。 */
	static upgrade(source: unknown): FightRecord {
		if (!source || typeof source !== 'object' || Array.isArray(source)) {
			throw new Error('录像格式错误');
		}

		const record = source as FightRecordData;
		if (!Number.isSafeInteger(record.version) || record.version < 1) {
			throw new Error('录像缺少有效版本号');
		}

		if (record.version !== FIGHT_RECORD_VERSION) {
			throw new Error('不支持的录像版本：' + record.version);
		}

		// 首版暂无历史协议；以后在此校验前添加逐版转换，禁止按当前协议猜测旧消息。
		for (const key of ['fightId', 'fid', 'globalId'] as const) {
			if (!Number.isSafeInteger(record[key]) || record[key] < 0) {
				throw new Error('录像字段错误：' + key);
			}
		}
		if (!Number.isSafeInteger(record.seed)) throw new Error('录像种子错误');

		if (
			!Array.isArray(record.map) ||
			record.map.length !== 2 ||
			record.map.some((n) => !Number.isSafeInteger(n) || n <= 0)
		) {
			throw new Error('录像地图尺寸错误');
		}

		if (
			!Array.isArray(record.messages) ||
			record.messages.some(
				(batch) =>
					!Array.isArray(batch) ||
					!batch.length ||
					batch.some((msg) => !Array.isArray(msg) || typeof msg[0] !== 'string'),
			)
		) {
			throw new Error('录像消息格式错误');
		}

		const first = record.messages[0]?.[0];
		if (first?.[0] !== 'start' || first[1] !== record.fid) {
			throw new Error('录像缺少匹配的start消息');
		}

		return new FightRecord(record);
	}
}

/** 文件中保存的纯数据；不包含类方法，字段说明见FightRecord。 */
export type FightRecordData = Pick<
	FightRecord,
	'version' | 'fightId' | 'fid' | 'seed' | 'globalId' | 'map' | 'messages'
>;
