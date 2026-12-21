# How bslog runs a query

For commands and examples, see the [CLI reference](cli-reference.md). The [authentication guide](authentication.md) covers credentials and regional endpoints.

## From command to SQL

`src/index.ts` registers the commands. Direct log commands share the options in `src/utils/options.ts`. The `query` command parses a GraphQL-like string in `src/parser/graphql.ts`. Both paths produce `QueryOptions`.

The query builder resolves a source through the Telemetry API and uses its team ID and table name to address the log tables. A normal query reads hot and archived rows with `UNION ALL`. Time bounds apply to both reads. Field selection, other filters, descending timestamp order and the limit apply to the combined rows.

`sql` bypasses source lookup. It preserves an explicit output format and otherwise appends `FORMAT JSONEachRow`. The client expects one JSON object per line.

## Multiple sources and follow mode

For multiple sources, bslog fetches each source, adds its name to the rows, sorts by descending timestamp and applies the overall limit. A single-source result keeps its original fields.

`tail --follow` uses hot storage for the first read and later polls. Each poll requests up to 50 rows per source, or fewer if the requested limit is lower. A tick that overlaps a running poll is skipped. A failed poll keeps the previous timestamps for the next attempt.

Follow mode is best effort. The merged page is limited before rows at or before each source's last timestamp are discarded. Rows sharing a timestamp or arriving in a burst larger than the poll limit can be missed. Use a bounded query with a larger limit to check a busy interval.
