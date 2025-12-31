import { pipe, te, TaskE, a } from "ti-fptsu/lib"
import postgres from "postgres"
import { toDomainError, DomainError } from "shared/errors"
import { l } from "jst-logger"

type DbError = DomainError<"DB_ERROR">

export type Db = ReturnType<typeof postgres>

export type SubredditConfig = {
  id: number
  name: string
  tier: number
  category: string
  enabled: boolean
}

export type DiscoveryLogEntry = {
  discoveredSubreddit: string
  discoveryQuery: string
  subscribers: number
  aiConfidence: number
  aiReasoning: string
  addedToConfig: boolean
}

export let createDb = (databaseUrl: string): Db => postgres(databaseUrl, { onnotice: () => {} })

export let getAllSubredditNames = (db: Db): TaskE<DbError, string[]> =>
  pipe(
    te.tryCatch(
      () => db<{ name: string }[]>`SELECT name FROM config_subreddits`,
      toDomainError("DB_ERROR"),
    ),
    te.map(a.map((r) => r.name.toLowerCase())),
  )

export let insertDiscoveredSubreddit = (
  db: Db,
  name: string,
  category: string,
  tier: number,
  subscriberCount: number,
  discoveryQuery: string,
): TaskE<DbError, void> =>
  pipe(
    te.tryCatch(
      () => insertSubredditQuery(db, name, category, tier, subscriberCount, discoveryQuery),
      toDomainError("DB_ERROR"),
    ),
    te.tapIO(
      () => () =>
        l.info(
          `Inserted subreddit ${name} (tier=${tier}, category=${category}, subscribers=${subscriberCount})`,
        ),
    ),
  )

export let logDiscovery = (db: Db, entry: DiscoveryLogEntry): TaskE<DbError, void> =>
  te.tryCatch(
    () =>
      db`
        INSERT INTO subreddit_discovery_log
          (discovered_subreddit, discovery_query, subscribers, ai_confidence, ai_reasoning, added_to_config, created_at)
        VALUES
          (${entry.discoveredSubreddit}, ${entry.discoveryQuery}, ${entry.subscribers},
           ${entry.aiConfidence}, ${entry.aiReasoning}, ${entry.addedToConfig}, NOW())
      `.then(() => void 0),
    toDomainError("DB_ERROR"),
  )

export let ensureDiscoveryLogTable = (db: Db): TaskE<DbError, void> =>
  te.tryCatch(
    () =>
      db`
        CREATE TABLE IF NOT EXISTS subreddit_discovery_log (
          id SERIAL PRIMARY KEY,
          discovered_subreddit VARCHAR(100) NOT NULL,
          discovery_query VARCHAR(200),
          subscribers INTEGER,
          ai_confidence DECIMAL(3,2),
          ai_reasoning TEXT,
          added_to_config BOOLEAN DEFAULT false,
          created_at TIMESTAMP DEFAULT NOW()
        )
      `.then(() => void 0),
    toDomainError("DB_ERROR"),
  )

let insertSubredditQuery = (
  db: Db,
  name: string,
  category: string,
  tier: number,
  subscriberCount: number,
  discoveryQuery: string,
) =>
  db`
    INSERT INTO config_subreddits (name, tier, category, enabled, subscriber_count, created_by, meta, created_at, updated_at)
    VALUES (${name}, ${tier}, ${category}, false, ${subscriberCount}, 'discovery', ${db.json({ discovered_from: discoveryQuery })}, NOW(), NOW())
    ON CONFLICT (name) DO UPDATE SET
      subscriber_count = EXCLUDED.subscriber_count,
      updated_at = NOW()
  `.then(() => void 0)
