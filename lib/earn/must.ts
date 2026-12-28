import { Fault } from "../team/domain";
export function must(condition: unknown, message: string, status = 400): asserts condition { if (!condition) throw new Fault(message, status); }
