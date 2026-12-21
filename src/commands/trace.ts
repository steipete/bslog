import { tailLogs, type TailOptions } from "./tail";

export function traceRequest(requestId: string, options: TailOptions): Promise<void> {
  return tailLogs({ ...options, where: { ...options.where, requestId } });
}
