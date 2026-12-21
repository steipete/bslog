import type { ApiResponse, Source } from "../types";
import { BetterStackClient } from "./client";

export class SourcesAPI {
  constructor(private readonly client = new BetterStackClient()) {}

  async listAll(): Promise<Source[]> {
    const sources: Source[] = [];
    for (let page = 1; ; page++) {
      const { data, pagination } = await this.client.telemetry<ApiResponse<Source[]>>(
        `/sources?page=${page}&per_page=50`,
      );
      sources.push(...data);
      const hasMore = pagination && pagination.page * pagination.per_page < pagination.total;
      if (!hasMore) return sources;
    }
  }

  async findByName(name: string): Promise<Source | null> {
    const sources = await this.listAll();
    return sources.find((source) => source.attributes.name === name) ?? null;
  }
}
