# Subreddit Discovery Job

Automated discovery of business-relevant subreddits using Reddit API and AI verification.

## Overview

The job discovers new subreddits by searching Reddit for business/startup-related terms, then uses AI (GLM) to verify each subreddit's relevance for finding business ideas.

## How It Works

### Entry Point: `runJobWithDeps`

[`src/index.ts:88`](./src/index.ts#L88)

```typescript
let runJobWithDeps = (deps: JobDeps): TaskE<JobError, DiscoveryResult[]> =>
  pipe(
    ensureDiscoveryLogTable(deps.db),
    te.flatMap(() => getAllSubredditNames(deps.db)),
    te.flatMap((existingNames) => discoverAndProcess(deps, existingNames)),
  )
```

This function orchestrates the discovery pipeline:

1. **Ensures logging table exists** - Creates `subreddit_discovery_log` table if missing ([`src/db.ts:72`](./src/db.ts#L72))
2. **Fetches existing subreddits** - Loads all known subreddit names from `config_subreddits` to avoid re-processing ([`src/db.ts:29`](./src/db.ts#L29))
3. **Runs discovery pipeline** - Searches Reddit and processes candidates

### Discovery Pipeline: `discoverAndProcess`

[`src/index.ts:97`](./src/index.ts#L97)

```typescript
let discoverAndProcess = (
  deps: JobDeps,
  existingNames: string[],
): TaskE<JobError, DiscoveryResult[]> =>
  pipe(
    DISCOVERY_QUERIES,
    a.reduce(
      te.of<JobError, AccumulatorState>({ seen: new Set(existingNames), results: [] }),
      (accTask, query) =>
        pipe(
          accTask,
          te.flatMap((acc) => searchAndProcessQuery(deps, query, acc)),
        ),
    ),
    te.map((acc) => acc.results),
  )
```

Iterates through 25 discovery queries ([`src/index.ts:26-52`](./src/index.ts#L26-L52)):

- "startup ideas", "side project", "small business", "saas", "entrepreneur", etc.

Uses an accumulator pattern to:

- Track `seen` subreddits across queries (avoids duplicates)
- Collect all `results` from processed candidates

### Per-Query Processing

For each query, the job:

1. **Searches Reddit** - Fetches up to 25 matching subreddits ([`src/reddit/discovery.ts:27`](./src/reddit/discovery.ts#L27))
2. **Filters candidates** - Removes NSFW, low-subscriber, and already-seen subreddits ([`src/index.ts:131`](./src/index.ts#L131))
3. **Verifies with AI** - Uses GLM to assess business relevance ([`src/verifier.ts:31`](./src/verifier.ts#L31))
4. **Saves results** - Inserts qualifying subreddits to `config_subreddits` and logs all discoveries

### AI Verification

The verifier ([`src/verifier.ts`](./src/verifier.ts)) evaluates each subreddit for:

- Problem discussions worth solving
- Product/service recommendation requests
- Complaints about existing solutions
- Business/side project ideas
- Professional industry discussions

Returns:

- `isRelevant: boolean`
- `confidence: 0.0-1.0`
- `suggestedCategory: "business" | "tech" | "finance" | "professional" | "hobby" | "local" | "other"`
- `suggestedTier: 1-4` (engagement potential)

Subreddits are added to config if `isRelevant && confidence >= 0.7`.

## Dependencies

- **Reddit API** - OAuth2 client for subreddit search
- **GLM API** - AI verification (glm-4-flash model)
- **PostgreSQL** - Stores config and discovery logs

## Database Tables

- `config_subreddits` - Stores discovered subreddits with tier/category
- `subreddit_discovery_log` - Logs all discovery attempts (for analysis)

## Environment Variables

See [`src/env.ts`](./src/env.ts) for required configuration.

## Kubernetes Deployment

Main project deploys with skaffold:

- `cronjob.yaml` - Scheduled discovery runs
- `job.yaml` - Manual one-off execution
- `Dockerfile` - Container build
- `skaffold.yaml` - Development deployment
