import {
  Array as Arr,
  Config,
  ConfigProvider,
  Effect,
  FileSystem,
  Option,
  Path,
  Schema,
  SchemaTransformation,
  String as Str
} from 'effect'
import { InvalidInput } from './errors.js'

export interface Inputs {
  readonly workspace: string
  readonly tackDir: string
  readonly pins: readonly string[]
  readonly exclude: readonly string[]
  readonly accept: boolean
  readonly tack: string
  readonly token: string
  readonly nixOptions: readonly string[]
  readonly prBody: string
}

// ConfigProvider.fromEnv() snapshots process.env on first use; read it live.
// The runner sets every declared input, so an empty value means unset.
const env = ConfigProvider.make((path) => {
  const name = Arr.join(Arr.map(path, String), '_')
  // oxlint-disable-next-line effecttsgo/process-env -- this is the Config source
  const value = Str.trim(process.env[name] ?? '')
  return Effect.succeed(value ? ConfigProvider.makeValue(value) : undefined)
})

const actionInputs = env.pipe(
  ConfigProvider.mapInput((path) => [
    `INPUT_${Str.toUpperCase(Arr.join(Arr.map(path, String), '_'))}`
  ])
)

const Separated = (separator: RegExp) =>
  Schema.String.pipe(
    Schema.decodeTo(
      Schema.Array(Schema.String),
      SchemaTransformation.transform<readonly string[], string>({
        decode: (text) =>
          Arr.filter(Str.split(text, separator), Str.isNonEmpty),
        encode: (items) => Arr.join(items, ' ')
      })
    )
  )

// The YAML 1.2 core booleans that core.getBooleanInput accepts.
const YamlBoolean = Schema.Literals([
  'true',
  'True',
  'TRUE',
  'false',
  'False',
  'FALSE'
]).pipe(
  Schema.decodeTo(
    Schema.Boolean,
    SchemaTransformation.transform({
      decode: (text) => Str.toLowerCase(text) === 'true',
      encode: (flag) => (flag ? 'true' : 'false')
    })
  )
)

const inputList = (name: string, separator = /[\s,]+/) =>
  Config.schema(Separated(separator), name)

const optional = (name: string) =>
  Config.String(name).pipe(Config.withDefault(''))

const inputs = Config.all({
  tackDir: Config.String('tack-dir').pipe(Config.option),
  flakeDir: optional('path-to-flake-dir'),
  pins: inputList('pins').pipe(
    Config.orElse(() => inputList('inputs')),
    Config.withDefault([])
  ),
  exclude: inputList('exclude').pipe(Config.withDefault([])),
  accept: Config.schema(YamlBoolean, 'accept').pipe(Config.withDefault(false)),
  tack: Config.String('tack').pipe(Config.withDefault('nixpkgs#tack')),
  token: optional('token'),
  nixOptions: inputList('nix-options', /\s+/).pipe(Config.withDefault([])),
  prBody: optional('pr-body')
}).pipe(
  Effect.provideService(ConfigProvider.ConfigProvider, actionInputs),
  Effect.mapError((error) => new InvalidInput({ message: error.cause.message }))
)

export const readInputs: Effect.Effect<
  Inputs,
  InvalidInput,
  FileSystem.FileSystem | Path.Path
> = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* Config.String('GITHUB_WORKSPACE').pipe(
    Config.withDefault(process.cwd()),
    Effect.provideService(ConfigProvider.ConfigProvider, env),
    Effect.orDie
  )
  const { tackDir: givenTackDir, flakeDir, ...read } = yield* inputs
  const tackDir = path.resolve(
    root,
    Option.getOrElse(givenTackDir, () => path.join(flakeDir, '.tack'))
  )

  if (!(yield* fs.exists(path.join(tackDir, 'pins.toml')).pipe(Effect.orDie))) {
    return yield* new InvalidInput({
      message: `No pins.toml found in ${tackDir}. Set the tack-dir input to the directory that holds your tack project.`
    })
  }

  return { ...read, workspace: root, tackDir }
})
