import {
  Array as Arr,
  Config,
  Context,
  Effect,
  flow,
  Layer,
  Option,
  Schema,
  Stream,
  String as Str
} from 'effect'
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http'
import { CheckRun } from './checks.ts'

export class GitHubError extends Schema.TaggedError<
  GitHubError,
  { readonly brand: unique symbol }
>()('GitHubError', { message: Schema.String }) {}

const WorkflowRun = Schema.Struct({
  workflow_id: Schema.Int,
  check_suite_id: Schema.Int
})

const WorkflowRuns = Schema.Struct({
  workflow_runs: Schema.Array(Schema.Struct({ check_suite_id: Schema.Int }))
})

const CheckRuns = Schema.Struct({ check_runs: Schema.Array(CheckRun) })

const Release = Schema.Struct({ id: Schema.Int })

const settings = Config.all({
  apiUrl: Config.String('GITHUB_API_URL').pipe(
    Config.withDefault('https://api.github.com')
  ),
  repository: Config.String('GITHUB_REPOSITORY'),
  token: Config.Redacted('GH_TOKEN')
})

export class GitHub extends Context.Service<
  GitHub,
  {
    // The check suites of every run of the current workflow on `sha`,
    // including the run with id `runId`.
    releaseSuites(
      runId: string,
      sha: string
    ): Effect.Effect<ReadonlySet<number>, GitHubError>
    checkRuns(sha: string): Effect.Effect<readonly CheckRun[], GitHubError>
    releaseExists(tag: string): Effect.Effect<boolean, GitHubError>
    createRelease(tag: string): Effect.Effect<void, GitHubError>
  }
>()('release/GitHub') {
  static readonly layer = Layer.effect(
    GitHub,
    Effect.gen(function* () {
      const { apiUrl, repository, token } = yield* settings
      const repoUrl = `${Str.replace(/\/+$/, '')(apiUrl)}/repos/${repository}`

      const http = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(
          flow(
            HttpClientRequest.setHeaders({
              Accept: 'application/vnd.github+json',
              'User-Agent': 'update-tack-pins-lock-release',
              'X-GitHub-Api-Version': '2022-11-28'
            }),
            HttpClientRequest.bearerToken(token)
          )
        )
      )
      const okOnly = HttpClient.filterStatusOk(http)

      const getJson = <S extends Schema.Constraint>(
        schema: S,
        request: HttpClientRequest.HttpClientRequest
      ) =>
        okOnly
          .execute(request)
          .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)))

      // Follows `Link: rel="next"`. The next URL is absolute, so only the first
      // request is built from the repository URL.
      const getPages = <A, S extends Schema.Constraint>(
        first: HttpClientRequest.HttpClientRequest,
        schema: S,
        items: (page: S['Type']) => readonly A[]
      ) =>
        Stream.paginate(first, (request) =>
          Effect.gen(function* () {
            const response = yield* okOnly.execute(request)
            const page =
              yield* HttpClientResponse.schemaBodyJson(schema)(response)
            const next = Option.map(
              HttpClientResponse.link(response, 'next'),
              (url) => HttpClientRequest.get(url)
            )
            return [items(page), next] as const
          })
        ).pipe(Stream.runCollect)

      const failed = (action: string) =>
        Effect.mapError(
          (cause: { readonly message: string }) =>
            new GitHubError({
              message: `GitHub ${action} failed: ${cause.message}`
            })
        )

      const releaseSuites = Effect.fn('GitHub.releaseSuites')(function* (
        runId: string,
        sha: string
      ) {
        const run = yield* getJson(
          WorkflowRun,
          HttpClientRequest.get(`${repoUrl}/actions/runs/${runId}`)
        )
        const runs = yield* getPages(
          HttpClientRequest.get(
            `${repoUrl}/actions/workflows/${run.workflow_id}/runs`,
            { urlParams: { head_sha: sha, per_page: 100 } }
          ),
          WorkflowRuns,
          (page) => page.workflow_runs
        )
        return new Set([
          run.check_suite_id,
          ...Arr.map(runs, (earlier) => earlier.check_suite_id)
        ])
      }, failed('workflow run lookup'))

      const checkRuns = Effect.fn('GitHub.checkRuns')(function* (sha: string) {
        return yield* getPages(
          HttpClientRequest.get(`${repoUrl}/commits/${sha}/check-runs`, {
            urlParams: { per_page: 100 }
          }),
          CheckRuns,
          (page) => page.check_runs
        )
      }, failed('check run lookup'))

      const releaseExists = Effect.fn('GitHub.releaseExists')(function* (
        tag: string
      ) {
        const response = yield* http.get(
          `${repoUrl}/releases/tags/${encodeURIComponent(tag)}`
        )
        if (response.status === 404) {
          return false
        }
        yield* HttpClientResponse.filterStatusOk(response)
        yield* HttpClientResponse.schemaBodyJson(Release)(response)
        return true
      }, failed('release lookup'))

      const createRelease = Effect.fn('GitHub.createRelease')(function* (
        tag: string
      ) {
        const request = yield* HttpClientRequest.post(
          `${repoUrl}/releases`
        ).pipe(
          HttpClientRequest.bodyJson({
            tag_name: tag,
            name: tag,
            generate_release_notes: true
          })
        )
        yield* getJson(Release, request)
      }, failed('release creation'))

      return GitHub.of({
        releaseSuites,
        checkRuns,
        releaseExists,
        createRelease
      })
    })
  )
}
