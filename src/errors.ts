import { Data } from 'effect'

export class InvalidInput extends Data.TaggedError('InvalidInput')<{
  message: string
}> {}

export class LockParseError extends Data.TaggedError('LockParseError')<{
  message: string
}> {}

export class TackNotFound extends Data.TaggedError('TackNotFound')<{
  message: string
}> {}

export class TackFailed extends Data.TaggedError('TackFailed')<{
  message: string
  exitCode: number
}> {}
