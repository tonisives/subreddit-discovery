import { pipe, te, TaskE, a } from "ti-fptsu/lib"
import { toDomainError, DomainError } from "shared/errors"
import { l } from "jst-logger"
import type { SubredditInfo } from "../types.js"

type DiscoveryError = DomainError<"REDDIT_SEARCH_ERROR" | "REDDIT_FETCH_ERROR">

type RedditSubredditData = {
  display_name: string
  subscribers: number
  public_description: string
  description: string
  over18: boolean
  created_utc: number
}

type RedditSearchResponse = {
  data: {
    children: Array<{ data: RedditSubredditData }>
  }
}

type RedditAboutResponse = {
  data: RedditSubredditData
}

export let searchSubreddits = (
  token: string,
  userAgent: string,
  query: string,
  limit: number = 25,
): TaskE<DiscoveryError, SubredditInfo[]> =>
  pipe(
    fetchSearchResults(token, userAgent, query, limit),
    te.map(mapSearchResponse),
    te.tapIO(logSearchResults(query)),
  )

export let fetchSubredditInfo = (
  token: string,
  userAgent: string,
  subredditName: string,
): TaskE<DiscoveryError, SubredditInfo> =>
  pipe(fetchAboutResponse(token, userAgent, subredditName), te.map(mapAboutResponse))

let fetchSearchResults = (
  token: string,
  userAgent: string,
  query: string,
  limit: number,
): TaskE<DiscoveryError, RedditSearchResponse> =>
  te.tryCatch(
    () =>
      fetch(
        `https://oauth.reddit.com/subreddits/search?q=${encodeURIComponent(query)}&limit=${limit}`,
        { headers: buildHeaders(token, userAgent) },
      )
        .then(validateResponse("search"))
        .then((r) => r.json() as Promise<RedditSearchResponse>),
    toDomainError("REDDIT_SEARCH_ERROR"),
  )

let fetchAboutResponse = (
  token: string,
  userAgent: string,
  subredditName: string,
): TaskE<DiscoveryError, RedditAboutResponse> =>
  te.tryCatch(
    () =>
      fetch(`https://oauth.reddit.com/r/${subredditName}/about`, {
        headers: buildHeaders(token, userAgent),
      })
        .then(validateResponse("fetch"))
        .then((r) => r.json() as Promise<RedditAboutResponse>),
    toDomainError("REDDIT_FETCH_ERROR"),
  )

let mapSearchResponse = (response: RedditSearchResponse): SubredditInfo[] =>
  pipe(
    response.data.children,
    a.map((c) => mapToSubredditInfo(c.data)),
  )

let mapAboutResponse = (response: RedditAboutResponse): SubredditInfo =>
  mapToSubredditInfo(response.data)

let logSearchResults = (query: string) => (results: SubredditInfo[]) => () =>
  l.info(`Reddit search for "${query}" returned ${results.length} results`)

let buildHeaders = (token: string, userAgent: string) => ({
  Authorization: `Bearer ${token}`,
  "User-Agent": userAgent,
})

let validateResponse =
  (context: string) =>
  (response: Response): Promise<Response> =>
    response.ok
      ? Promise.resolve(response)
      : response
          .text()
          .then((text) =>
            Promise.reject(new Error(`Reddit ${context} error: ${response.status} - ${text}`)),
          )

let mapToSubredditInfo = (data: RedditSubredditData): SubredditInfo => ({
  name: data.display_name,
  subscribers: data.subscribers,
  description: data.description || "",
  publicDescription: data.public_description || "",
  over18: data.over18,
  created: new Date(data.created_utc * 1000),
})
