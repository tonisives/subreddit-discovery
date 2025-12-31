import { pipe, te, TaskE, a } from "ti-fptsu/lib"
import { DomainError } from "shared/errors"
import { l } from "jst-logger"
import { getEnv } from "./env.js"
import {
  createDb,
  getAllSubredditNames,
  insertDiscoveredSubreddit,
  logDiscovery,
  ensureDiscoveryLogTable,
  Db,
  DiscoveryLogEntry,
} from "./db.js"
import { createRedditClient, RedditClient } from "./reddit/client.js"
import { searchSubreddits } from "./reddit/discovery.js"
import { createVerifier, Verifier } from "./verifier.js"
import type {
  SubredditInfo,
  DiscoveryResult,
  DiscoveryCandidate,
  VerificationResult,
} from "./types.js"

type JobError = DomainError<string>

let DISCOVERY_QUERIES = [
  "startup ideas",
  "side project",
  "small business",
  "saas",
  "entrepreneur",
  "freelance",
  "indie hacker",
  "business advice",
  "passive income",
  "ecommerce",
  "dropshipping",
  "consulting",
  "agency",
  "b2b",
  "software development",
  "web development",
  "devops",
  "marketing",
  "seo",
  "copywriting",
  "accounting",
  "bookkeeping",
  "real estate investing",
  "stock trading",
  "personal finance",
]

type JobDeps = {
  db: Db
  redditClient: RedditClient
  verifier: Verifier
  userAgent: string
  minSubscribers: number
}

let main = (): Promise<void> =>
  pipe(
    runDiscoveryJob(),
    te.fold(
      (error) => () => Promise.resolve(handleError(error)),
      (results) => () => Promise.resolve(handleSuccess(results)),
    ),
  )()

let runDiscoveryJob = (): TaskE<JobError, DiscoveryResult[]> => {
  let env = getEnv()
  let deps: JobDeps = {
    db: createDb(env.DATABASE_URL),
    redditClient: createRedditClient({
      clientId: env.REDDIT_CLIENT_ID,
      clientSecret: env.REDDIT_CLIENT_SECRET,
      userAgent: env.REDDIT_USER_AGENT,
    }),
    verifier: createVerifier(env.GLM_API_KEY, env.GLM_MODEL),
    userAgent: env.REDDIT_USER_AGENT,
    minSubscribers: env.MIN_SUBSCRIBERS,
  }

  return runJobWithDeps(deps)
}

let runJobWithDeps = (deps: JobDeps): TaskE<JobError, DiscoveryResult[]> =>
  pipe(
    ensureDiscoveryLogTable(deps.db),
    te.flatMap(() => getAllSubredditNames(deps.db)),
    te.flatMap((existingNames) => discoverAndProcess(deps, existingNames)),
  )

type AccumulatorState = { seen: Set<string>; results: DiscoveryResult[] }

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

let searchAndProcessQuery = (
  deps: JobDeps,
  query: string,
  acc: AccumulatorState,
): TaskE<JobError, AccumulatorState> =>
  pipe(
    deps.redditClient.getToken(),
    te.flatMap((token) => searchSubreddits(token, deps.userAgent, query, 25)),
    te.map((results) => filterNewCandidates(results, query, acc.seen, deps.minSubscribers)),
    te.tapIO(
      (candidates) => () =>
        l.info(`Processing ${candidates.length} candidates from query "${query}"`),
    ),
    te.flatMap((candidates) => processCandidates(deps, candidates)),
    te.map((newResults) => ({ seen: acc.seen, results: [...acc.results, ...newResults] })),
  )

let filterNewCandidates = (
  results: SubredditInfo[],
  query: string,
  seen: Set<string>,
  minSubscribers: number,
): DiscoveryCandidate[] =>
  pipe(
    results,
    a.filter(
      (r) => !r.over18 && r.subscribers >= minSubscribers && !seen.has(r.name.toLowerCase()),
    ),
    a.map((info) => {
      seen.add(info.name.toLowerCase())
      return { info, query }
    }),
  )

let processCandidates = (
  deps: JobDeps,
  candidates: DiscoveryCandidate[],
): TaskE<JobError, DiscoveryResult[]> =>
  pipe(
    candidates,
    a.map((candidate) => processCandidate(deps, candidate)),
    te.sequenceSeqArray,
    te.map((results) => [...results]),
  )

let processCandidate = (
  deps: JobDeps,
  candidate: DiscoveryCandidate,
): TaskE<JobError, DiscoveryResult> =>
  pipe(
    deps.verifier.verify(candidate.info),
    te.flatMap((result) => saveVerificationResult(deps.db, candidate, result)),
  )

let saveVerificationResult = (
  db: Db,
  candidate: DiscoveryCandidate,
  result: VerificationResult,
): TaskE<JobError, DiscoveryResult> =>
  pipe(
    result.isRelevant && result.confidence >= 0.7
      ? saveAndMarkAdded(db, candidate, result)
      : te.of(buildDiscoveryResult(candidate, result, false)),
    te.flatMap((finalResult) => logAndReturn(db, candidate, result, finalResult)),
  )

let saveAndMarkAdded = (
  db: Db,
  candidate: DiscoveryCandidate,
  result: VerificationResult,
): TaskE<JobError, DiscoveryResult> =>
  pipe(
    insertDiscoveredSubreddit(
      db,
      result.subreddit,
      result.suggestedCategory,
      result.suggestedTier,
      candidate.info.subscribers,
      candidate.query,
    ),
    te.map(() => buildDiscoveryResult(candidate, result, true)),
  )

let buildDiscoveryResult = (
  candidate: DiscoveryCandidate,
  result: VerificationResult,
  addedToConfig: boolean,
): DiscoveryResult => ({
  subreddit: result.subreddit,
  subscribers: candidate.info.subscribers,
  category: result.suggestedCategory,
  tier: result.suggestedTier,
  confidence: result.confidence,
  reasoning: result.reasoning,
  addedToConfig,
})

let logAndReturn = (
  db: Db,
  candidate: DiscoveryCandidate,
  result: VerificationResult,
  finalResult: DiscoveryResult,
): TaskE<JobError, DiscoveryResult> =>
  pipe(
    logDiscovery(db, buildLogEntry(candidate, result, finalResult)),
    te.map(() => finalResult),
  )

let buildLogEntry = (
  candidate: DiscoveryCandidate,
  result: VerificationResult,
  finalResult: DiscoveryResult,
): DiscoveryLogEntry => ({
  discoveredSubreddit: result.subreddit,
  discoveryQuery: candidate.query,
  subscribers: candidate.info.subscribers,
  aiConfidence: result.confidence,
  aiReasoning: result.reasoning,
  addedToConfig: finalResult.addedToConfig,
})

let handleError = (error: JobError): void => {
  l.error(`Discovery job failed: ${error.message}`)
  process.exit(1)
}

let handleSuccess = (results: DiscoveryResult[]): void => {
  let added = pipe(
    results,
    a.filter((r) => r.addedToConfig),
  )
  l.info(
    `Discovery job completed. Processed ${results.length} candidates, added ${added.length} new subreddits.`,
  )
}

main()
