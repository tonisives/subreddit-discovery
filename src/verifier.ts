import { pipe, te, TaskE, a } from "ti-fptsu/lib"
import { toDomainError, DomainError } from "shared/errors"
import { createGLMClient, callGLMApi } from "shared/llm/glm-client"
import { l } from "jst-logger"
import type { SubredditInfo, VerificationResult } from "./types.js"

type VerifierError = DomainError<"VERIFICATION_ERROR">

type GLMVerificationResponse = {
  isRelevant: boolean
  confidence: number
  suggestedCategory: string
  suggestedTier: number
  reasoning: string
}

export type Verifier = {
  verify: (info: SubredditInfo) => TaskE<VerifierError, VerificationResult>
  verifyBatch: (infos: SubredditInfo[]) => TaskE<VerifierError, VerificationResult[]>
}

export let createVerifier = (apiKey: string, model: string = "glm-4-flash"): Verifier => {
  let client = createGLMClient(apiKey, model)

  return {
    verify: (info) => verifySingle(client, info),
    verifyBatch: (infos) => verifyBatch(client, infos),
  }
}

export let verifySingle = (
  client: ReturnType<typeof createGLMClient>,
  info: SubredditInfo,
): TaskE<VerifierError, VerificationResult> =>
  pipe(
    te.tryCatch(() => callGLMApi(client, SYSTEM_PROMPT, buildUserPrompt(info), 500), toDomainError("VERIFICATION_ERROR")),
    te.flatMap(parseVerificationResponse(info.name)),
    te.tapIO(logVerificationResult),
  )

export let verifyBatch = (
  client: ReturnType<typeof createGLMClient>,
  infos: SubredditInfo[],
): TaskE<VerifierError, VerificationResult[]> =>
  pipe(
    infos,
    a.map((info) => verifySingle(client, info)),
    te.sequenceSeqArray,
    te.map((results) => [...results]),
  )

let parseVerificationResponse =
  (subredditName: string) =>
  (response: string): TaskE<VerifierError, VerificationResult> =>
    te.tryCatch(() => parseJsonResponse(subredditName, response), toDomainError("VERIFICATION_ERROR"))

let extractJson = (response: string): string => {
  let codeBlockMatch = response.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (codeBlockMatch) return codeBlockMatch[1].trim()

  let jsonMatch = response.match(/\{[\s\S]*\}/)
  if (jsonMatch) return jsonMatch[0]

  return response
}

let parseJsonResponse = (subredditName: string, response: string): Promise<VerificationResult> => {
  try {
    let jsonStr = extractJson(response)
    let parsed = JSON.parse(jsonStr) as GLMVerificationResponse

    return Promise.resolve({
      subreddit: subredditName,
      isRelevant: parsed.isRelevant,
      confidence: parsed.confidence,
      suggestedCategory: parsed.suggestedCategory,
      suggestedTier: parsed.suggestedTier,
      reasoning: parsed.reasoning,
    })
  } catch {
    l.warn(`Failed to parse JSON for r/${subredditName}, marking as not relevant: ${response.slice(0, 100)}`)
    return Promise.resolve({
      subreddit: subredditName,
      isRelevant: false,
      confidence: 0,
      suggestedCategory: "other",
      suggestedTier: 4,
      reasoning: "Failed to parse AI response",
    })
  }
}

let logVerificationResult = (result: VerificationResult) => () =>
  l.info(
    `Verified r/${result.subreddit}: relevant=${result.isRelevant}, confidence=${result.confidence}, category=${result.suggestedCategory}`,
  )

let buildUserPrompt = (info: SubredditInfo): string => `
Subreddit: r/${info.name}
Subscribers: ${info.subscribers.toLocaleString()}
Public Description: ${info.publicDescription || "None"}
Full Description: ${info.description.slice(0, 1000) || "None"}
Created: ${info.created.toISOString().split("T")[0]}
NSFW: ${info.over18}

Analyze this subreddit and determine if it's relevant for discovering business/startup ideas.
`

let SYSTEM_PROMPT = `You are an expert at evaluating subreddits for their potential to surface business and startup ideas.

Your task is to determine if a subreddit is relevant for finding:
- People discussing problems they want solved
- Requests for product/service recommendations
- Complaints about existing solutions
- Ideas for new businesses or side projects
- Professional discussions about industry trends

RELEVANT subreddits typically include:
- Entrepreneurship and business (startups, smallbusiness, SaaS, etc.)
- Professional/industry communities (accounting, devops, marketing, etc.)
- Hobby communities with commercial potential (woodworking, photography, etc.)
- Local/regional business communities
- Technology and software development
- Finance and investing communities

NOT RELEVANT subreddits include:
- Pure entertainment (memes, jokes, gaming highlights)
- Pet/animal picture sharing
- Language learning or general education
- Political/news subreddits
- Dating/relationship advice
- General Q&A (askreddit, eli5)
- NSFW content
- Sports fan communities (unless business-focused)

Respond in JSON format:
{
  "isRelevant": boolean,
  "confidence": number (0.0-1.0),
  "suggestedCategory": string (one of: "business", "tech", "finance", "professional", "hobby", "local", "other"),
  "suggestedTier": number (1-4, where 1=highest engagement potential, 4=lowest),
  "reasoning": string (brief explanation)
}

Be strict - only mark as relevant if the subreddit genuinely has potential for business idea discovery.
`
