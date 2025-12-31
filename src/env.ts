import { l } from "jst-logger"

export type Env = {
  DATABASE_URL: string
  GLM_API_KEY: string
  GLM_MODEL: string
  REDDIT_CLIENT_ID: string
  REDDIT_CLIENT_SECRET: string
  REDDIT_USER_AGENT: string
  MIN_SUBSCRIBERS: number
  BATCH_SIZE: number
}

export let getEnv = (): Env => {
  let databaseUrl = process.env.DATABASE_URL
  let glmApiKey = process.env.GLM_API_KEY
  let redditClientId = process.env.REDDIT_CLIENT_ID
  let redditClientSecret = process.env.REDDIT_CLIENT_SECRET
  let redditUserAgent = process.env.REDDIT_USER_AGENT

  if (!databaseUrl) {
    l.error("DATABASE_URL environment variable is required")
    process.exit(1)
  }

  if (!glmApiKey) {
    l.error("GLM_API_KEY environment variable is required")
    process.exit(1)
  }

  if (!redditClientId) {
    l.error("REDDIT_CLIENT_ID environment variable is required")
    process.exit(1)
  }

  if (!redditClientSecret) {
    l.error("REDDIT_CLIENT_SECRET environment variable is required")
    process.exit(1)
  }

  if (!redditUserAgent) {
    l.error("REDDIT_USER_AGENT environment variable is required")
    process.exit(1)
  }

  return {
    DATABASE_URL: databaseUrl,
    GLM_API_KEY: glmApiKey,
    GLM_MODEL: process.env.GLM_MODEL || "glm-4-flash",
    REDDIT_CLIENT_ID: redditClientId,
    REDDIT_CLIENT_SECRET: redditClientSecret,
    REDDIT_USER_AGENT: redditUserAgent,
    MIN_SUBSCRIBERS: parseInt(process.env.MIN_SUBSCRIBERS || "500", 10),
    BATCH_SIZE: parseInt(process.env.BATCH_SIZE || "20", 10),
  }
}
