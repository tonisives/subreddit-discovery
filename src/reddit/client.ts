import { pipe, te, TaskE } from "ti-fptsu/lib"
import { toDomainError, DomainError } from "shared/errors"

export type RedditCredentials = {
  clientId: string
  clientSecret: string
  userAgent: string
}

type AccessToken = {
  token: string
  expiresAt: number
}

type RedditError = DomainError<"REDDIT_OAUTH_ERROR">

export type RedditClient = {
  getToken: () => TaskE<RedditError, string>
}

export let createRedditClient = (credentials: RedditCredentials): RedditClient => ({
  getToken: () => getTokenWithCache(credentials),
})

let tokenCache: AccessToken | null = null

let getTokenWithCache = (credentials: RedditCredentials): TaskE<RedditError, string> =>
  pipe(
    te.fromIO(() => tokenCache),
    te.flatMap((cached) =>
      isCachedTokenValid(cached) ? te.of(cached!.token) : fetchAndCacheToken(credentials),
    ),
  )

let fetchAndCacheToken = (credentials: RedditCredentials): TaskE<RedditError, string> =>
  pipe(
    fetchNewToken(credentials),
    te.tap((newToken) =>
      te.fromIO(() => {
        tokenCache = newToken
      }),
    ),
    te.map((t) => t.token),
  )

let isCachedTokenValid = (token: AccessToken | null): boolean =>
  token != null && token.expiresAt > Date.now() + 60000

let fetchNewToken = (credentials: RedditCredentials): TaskE<RedditError, AccessToken> =>
  te.tryCatch(
    () =>
      fetch("https://www.reddit.com/api/v1/access_token", {
        method: "POST",
        headers: {
          Authorization: `Basic ${btoa(`${credentials.clientId}:${credentials.clientSecret}`)}`,
          "User-Agent": credentials.userAgent,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ grant_type: "client_credentials" }).toString(),
      })
        .then(parseTokenResponse)
        .then((data) => ({
          token: data.access_token,
          expiresAt: Date.now() + data.expires_in * 1000,
        })),
    toDomainError("REDDIT_OAUTH_ERROR"),
  )

type TokenResponse = {
  access_token: string
  expires_in: number
}

let parseTokenResponse = (response: Response): Promise<TokenResponse> =>
  response.ok
    ? response.json()
    : response
        .text()
        .then((text) =>
          Promise.reject(new Error(`Reddit OAuth error: ${response.status} - ${text}`)),
        )
