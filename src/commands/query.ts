import chalk from "chalk";
import { QueryAPI } from "../api/query";
import { parseGraphQLQuery } from "../parser/graphql";
import type { QueryOptions } from "../types";
import { addToHistory } from "../utils/config";
import { formatOutput, type DisplayRow, type OutputFormat } from "../utils/formatter";

function printResults(results: DisplayRow[], format: OutputFormat): void {
  console.log(formatOutput(results, format));
  console.error(
    results.length
      ? chalk.gray(`\n${results.length} results returned`)
      : chalk.yellow("\nNo results found"),
  );
}

export async function runQuery(
  query: string,
  options: QueryOptions & { format?: OutputFormat },
): Promise<void> {
  const api = new QueryAPI();
  try {
    const parsed = parseGraphQLQuery(query);
    addToHistory(query);
    printResults(await api.execute({ ...parsed, ...options }), options.format || "pretty");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(chalk.red(`Query error: ${message}`));
    process.exit(1);
  }
}

export async function runSql(sql: string, options: { format?: OutputFormat }): Promise<void> {
  const api = new QueryAPI();
  try {
    addToHistory(`SQL: ${sql}`);
    printResults(await api.executeSql(sql), options.format || "json");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(chalk.red(`SQL error: ${message}`));
    process.exit(1);
  }
}
