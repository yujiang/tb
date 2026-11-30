import type { AllDatas } from '../../src';

/** 原始JSON测试夹具：表名固定，行允许动态字段，用于缺项、错误配置和导表边界测试。 */
export type XlsTestTables = {
	[Key in keyof AllDatas]: Record<number, any>;
} & Record<string, Record<number, any>>;
