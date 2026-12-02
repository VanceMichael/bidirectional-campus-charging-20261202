import { devices } from './devices.ts';
import { operator } from './operator.ts';

devices().listen(Number(process.env.GUN_PORT ?? 9071), '127.0.0.1');
operator().listen(Number(process.env.OPERATOR_PORT ?? 9072), '127.0.0.1');
console.log('桩网关与运营商联调端已启动');
