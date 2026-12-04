import { assert, describe, it } from '@effect/vitest'
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  Layer,
  Schema,
  String as Str
} from 'effect'
import {
  HttpClient,
  type HttpClientRequest,
  HttpClientResponse
} from 'effect/http'
import { GitHub, GitHubError } from './github.ts'

const API = 'https://api.example.test'
const SHA = 'abc1234'

interface Seen {
  readonly method: string
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
}

const bodyText = (request: HttpClientRequest.HttpClientRequest) =>
  request.body._tag === 'Uint8Array'
    ? new TextDecoder().decode(request.body.body)
    : ''

// A GitHub service wired to a fake HttpClient. `respond` answers each request
// and `seen` records what the service sent.
const harness = (
  respond: (url: URL) => Response,
  env: Record<string, string> = { GITHUB_API_URL: API }
) => {
  const seen: Seen[] = []
  const client = HttpClient.make((request, url) =>
    Effect.sync(() => {
      seen.push({
        method: request.method,
        url: url.href,
        headers: request.headers,
        body: bodyText(request)
      })
      return HttpClientResponse.fromWeb(request, respond(url))
    })
  )
  const layer = GitHub.layer.pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient)(client)),
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.fromEnvRecord({
          GITHUB_REPOSITORY: 'o/r',
          GH_TOKEN: 'secret-token',
          ...env
        })
      )
    )
  )
  return { seen, layer }
}

const checkRun = (name: string, suite: number) => ({
  name,
  status: 'completed',
  conclusion: 'success',
  check_suite: { id: suite }
})

const next = (url: string) => ({ headers: { link: `<${url}>; rel="next"` } })

describe('GitHub', () => {
  it.effect('follows the Link header across check run pages', () => {
    const second = `${API}/repos/o/r/commits/${SHA}/check-runs?per_page=100&page=2`
    const { seen, layer } = harness((url) =>
      url.searchParams.get('page') === '2'
        ? Response.json({ check_runs: [checkRun('lint', 2)] })
        : Response.json({ check_runs: [checkRun('ci', 1)] }, next(second))
    )
    return Effect.gen(function* () {
      const github = yield* GitHub
      const runs = yield* github.checkRuns(SHA)
      assert.deepStrictEqual(
        Arr.map(runs, (run) => run.name),
        ['ci', 'lint']
      )
      assert.deepStrictEqual(
        Arr.map(seen, (request) => request.url),
        [`${API}/repos/o/r/commits/${SHA}/check-runs?per_page=100`, second]
      )
    }).pipe(Effect.provide(layer))
  })

  it.effect('authenticates every request, including later pages', () => {
    const { seen, layer } = harness((url) =>
      url.searchParams.get('page') === '2'
        ? Response.json({ check_runs: [] })
        : Response.json(
            { check_runs: [] },
            next(`${API}/repos/o/r/commits/${SHA}/check-runs?page=2`)
          )
    )
    return Effect.gen(function* () {
      yield* (yield* GitHub).checkRuns(SHA)
      assert.strictEqual(seen.length, 2)
      for (const request of seen) {
        assert.strictEqual(request.headers.authorization, 'Bearer secret-token')
        assert.strictEqual(
          request.headers.accept,
          'application/vnd.github+json'
        )
        assert.isString(request.headers['user-agent'])
      }
    }).pipe(Effect.provide(layer))
  })

  it.effect('defaults to the public GitHub API', () => {
    const { seen, layer } = harness(() => Response.json({ check_runs: [] }), {})
    return Effect.gen(function* () {
      yield* (yield* GitHub).checkRuns(SHA)
      assert.strictEqual(
        seen[0]?.url,
        `https://api.github.com/repos/o/r/commits/${SHA}/check-runs?per_page=100`
      )
    }).pipe(Effect.provide(layer))
  })

  it.effect('combines the current suite with every run of the workflow', () => {
    const second = `${API}/repos/o/r/actions/workflows/7/runs?head_sha=${SHA}&per_page=100&page=2`
    const { seen, layer } = harness((url) => {
      if (Str.endsWith('/actions/runs/1')(url.pathname)) {
        return Response.json({ workflow_id: 7, check_suite_id: 99 })
      }
      return url.searchParams.get('page') === '2'
        ? Response.json({ workflow_runs: [{ check_suite_id: 97 }] })
        : Response.json(
            { workflow_runs: [{ check_suite_id: 98 }, { check_suite_id: 99 }] },
            next(second)
          )
    })
    return Effect.gen(function* () {
      const suites = yield* (yield* GitHub).releaseSuites('1', SHA)
      assert.deepStrictEqual([...suites].sort(), [97, 98, 99])
      assert.deepStrictEqual(
        Arr.map(seen, (request) => request.url),
        [
          `${API}/repos/o/r/actions/runs/1`,
          `${API}/repos/o/r/actions/workflows/7/runs?head_sha=${SHA}&per_page=100`,
          second
        ]
      )
    }).pipe(Effect.provide(layer))
  })

  it.effect('keeps the current suite when the workflow lists no runs', () => {
    const { layer } = harness((url) =>
      Str.endsWith('/actions/runs/1')(url.pathname)
        ? Response.json({ workflow_id: 7, check_suite_id: 99 })
        : Response.json({ workflow_runs: [] })
    )
    return Effect.gen(function* () {
      const suites = yield* (yield* GitHub).releaseSuites('1', SHA)
      assert.deepStrictEqual([...suites], [99])
    }).pipe(Effect.provide(layer))
  })

  describe('releaseExists', () => {
    it.effect('is true for a release', () => {
      const { seen, layer } = harness(() => Response.json({ id: 5 }))
      return Effect.gen(function* () {
        assert.isTrue(yield* (yield* GitHub).releaseExists('v1.0.0'))
        assert.strictEqual(
          seen[0]?.url,
          `${API}/repos/o/r/releases/tags/v1.0.0`
        )
      }).pipe(Effect.provide(layer))
    })

    it.effect('is false when GitHub answers 404', () => {
      const { layer } = harness(() =>
        Response.json({ message: 'Not Found' }, { status: 404 })
      )
      return Effect.gen(function* () {
        assert.isFalse(yield* (yield* GitHub).releaseExists('v1.0.0'))
      }).pipe(Effect.provide(layer))
    })

    it.effect('fails on any other status', () => {
      const { layer } = harness(() =>
        Response.json({ message: 'boom' }, { status: 500 })
      )
      return Effect.gen(function* () {
        const error = yield* Effect.flip(
          (yield* GitHub).releaseExists('v1.0.0')
        )
        assert.instanceOf(error, GitHubError)
      }).pipe(Effect.provide(layer))
    })
  })

  it.effect('creates a release with generated notes', () => {
    const { seen, layer } = harness(() =>
      Response.json({ id: 5 }, { status: 201 })
    )
    return Effect.gen(function* () {
      yield* (yield* GitHub).createRelease('v1.2.3')
      assert.strictEqual(seen.length, 1)
      assert.strictEqual(seen[0]?.method, 'POST')
      assert.strictEqual(seen[0]?.url, `${API}/repos/o/r/releases`)
      assert.strictEqual(seen[0]?.headers.authorization, 'Bearer secret-token')
      assert.deepStrictEqual(
        yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(
          seen[0]?.body ?? ''
        ),
        {
          tag_name: 'v1.2.3',
          name: 'v1.2.3',
          generate_release_notes: true
        }
      )
    }).pipe(Effect.provide(layer))
  })

  it.effect('fails with a GitHubError on an error status', () => {
    const { layer } = harness(() =>
      Response.json({ message: 'Forbidden' }, { status: 403 })
    )
    return Effect.gen(function* () {
      const error = yield* Effect.flip((yield* GitHub).checkRuns(SHA))
      assert.instanceOf(error, GitHubError)
      assert.include(error.message, 'check run lookup failed')
    }).pipe(Effect.provide(layer))
  })

  it.effect('fails with a GitHubError on a response of the wrong shape', () => {
    const { layer } = harness(() =>
      Response.json({ check_runs: [{ name: 1 }] })
    )
    return Effect.gen(function* () {
      const error = yield* Effect.flip((yield* GitHub).checkRuns(SHA))
      assert.instanceOf(error, GitHubError)
    }).pipe(Effect.provide(layer))
  })
})
