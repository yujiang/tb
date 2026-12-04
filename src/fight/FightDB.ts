import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { strict as assert } from 'node:assert';
import type { FightRecordData } from './FightRecord';

/** 单个Game的存储接口；宿主通过setDBFactory提供数据库实现。录像的编号分配与Top限额须由存储实现原子保证。 */
export abstract class FightDB {
	abstract load<T = unknown>(key: string): Promise<T | undefined>;
	abstract save(key: string, value: unknown): Promise<void>;
	/** 保存录像并返回文件名形式的编号；directory默认./record，limit省略不限量，满额返回undefined。 */
	abstract saveRecord(
		id: number,
		value: FightRecordData,
		directory?: string,
		limit?: number,
	): Promise<string | undefined>;
	/** 读取录像原始数据，不存在或读取失败时抛错；协议校验由FightRecord负责。 */
	abstract loadRecord(id: number, sequence: number, directory?: string): Promise<unknown>;
	/** 列出本Game指定战斗配置的录像名称，按数值序号升序；无记录时返回空数组。 */
	abstract listRecords(id: number, directory?: string): Promise<string[]>;
}

/** 当前使用JSON文件；每个实例固定Game，通用存档与录像均按Game分目录。 */
export class FileFightDB extends FightDB {
	readonly directory: string;

	constructor(
		readonly gameid: number,
		directory = process.env.GAME_DB_DIR ?? './db',
	) {
		super();
		checkFightGameId(gameid);
		this.directory = resolve(directory);
	}

	private file(key: string): string {
		if (!/^[a-zA-Z0-9_-]+$/.test(key)) throw new Error('非法数据库键');

		return resolve(this.directory, String(this.gameid), key + '.json');
	}

	/** 只有文件不存在才视为无记录，权限和JSON解析错误由调用者处理。 */
	async load<T = unknown>(key: string): Promise<T | undefined> {
		try {
			return JSON.parse(await readFile(this.file(key), 'utf8')) as T;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;

			throw error;
		}
	}

	/** 同目录写临时文件再替换，避免写入中断破坏原存档。 */
	async save(key: string, value: unknown): Promise<void> {
		const file = this.file(key);
		const json = JSON.stringify(value, null, 2);
		if (json === undefined) throw new Error('存档数据不能为空');

		const temporary = file + '.' + randomUUID() + '.tmp';
		await mkdir(dirname(file), { recursive: true });
		try {
			await writeFile(temporary, json, { encoding: 'utf8', flag: 'wx' });
			await rename(temporary, file);
		} finally {
			await unlink(temporary).catch((error) => {
				if (error.code !== 'ENOENT') throw error;
			});
		}
	}

	private recordDirectory(directory: string): string {
		return resolve(directory, String(this.gameid));
	}

	private recordPrefix(id: number): string {
		assert.ok(Number.isSafeInteger(id) && id >= 0, '战斗ID必须是非负安全整数');
		return 'f' + id + '_';
	}

	async listRecords(id: number, directory = './record'): Promise<string[]> {
		const prefix = this.recordPrefix(id);
		let files: string[];
		try {
			files = await readdir(this.recordDirectory(directory));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];

			throw error;
		}
		const pattern = new RegExp('^' + prefix + '([1-9][0-9]*)\\.json$');
		return files
			.filter((file) => pattern.test(file))
			.sort((a, b) => this.sequence(a) - this.sequence(b));
	}

	private sequence(file: string): number {
		return Number(file.slice(file.lastIndexOf('_') + 1, -5));
	}

	async saveRecord(
		id: number,
		value: FightRecordData,
		directory = './record',
		limit?: number,
	): Promise<string | undefined> {
		const prefix = this.recordPrefix(id);
		if (limit !== undefined) {
			assert.ok(Number.isSafeInteger(limit) && limit >= 0, 'Top必须是非负安全整数');
		}
		// 首次await前固定快照，等待IO期间修改录像不影响本次保存。
		const json = JSON.stringify(value);
		const folder = this.recordDirectory(directory);
		await mkdir(folder, { recursive: true });
		const files = await this.listRecords(id, directory);
		let sequence = files.length ? this.sequence(files[files.length - 1]) + 1 : 1;
		for (;;) {
			if (limit !== undefined && sequence > limit) {
				return;
			}

			if (!Number.isSafeInteger(sequence)) throw new Error('录像序号已耗尽');

			const name = prefix + sequence + '.json';
			try {
				await writeFile(resolve(folder, name), json, { flag: 'wx', encoding: 'utf8' });
				return name;
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;

				sequence++;
			}
		}
	}

	async loadRecord(id: number, sequence: number, directory = './record'): Promise<unknown> {
		const prefix = this.recordPrefix(id);
		assert.ok(Number.isSafeInteger(sequence) && sequence > 0, '录像序号必须是正安全整数');
		const data = await readFile(
			resolve(this.recordDirectory(directory), prefix + sequence + '.json'),
			'utf8',
		);
		return JSON.parse(data);
	}
}

// FightServer独立运行时的默认Game；由宿主启动时设置，不改变已创建战斗。
let gameid = 101;

/** 游戏ID为正安全整数；不占用战斗配置表ID。 */
export function checkFightGameId(id: number): void {
	assert.ok(Number.isSafeInteger(id) && id > 0, 'gameId必须是正安全整数');
}

/** 设置独立运行的游戏ID，默认101；已有战斗保留原归属。 */
export function setFightGameId(id: number): void {
	checkFightGameId(id);
	gameid = id;
}

export function getFightGameId(): number {
	return gameid;
}

let dbFactory: (gameId: number) => FightDB = (gameId) => new FileFightDB(gameId);

/** 替换各Game的存储入口；工厂接收所属gameId，传undefined恢复文件实现。宿主可在工厂内复用数据库连接。 */
export function setFightDBFactory(factory?: (gameId: number) => FightDB): void {
	dbFactory = factory ?? ((gameId) => new FileFightDB(gameId));
}

/** 省略gameId时使用独立运行配置；显式非法ID不会回退到默认游戏。 */
export function getFightDB(gameId = getFightGameId()): FightDB {
	checkFightGameId(gameId);
	return dbFactory(gameId);
}
