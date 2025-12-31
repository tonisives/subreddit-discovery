export type SubredditInfo = {
  name: string
  subscribers: number
  description: string
  publicDescription: string
  over18: boolean
  created: Date
}

export type VerificationResult = {
  subreddit: string
  isRelevant: boolean
  confidence: number
  suggestedCategory: string
  suggestedTier: number
  reasoning: string
}

export type DiscoveryCandidate = {
  info: SubredditInfo
  query: string
}

export type DiscoveryResult = {
  subreddit: string
  subscribers: number
  category: string
  tier: number
  confidence: number
  reasoning: string
  addedToConfig: boolean
}
