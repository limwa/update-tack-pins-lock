import { Schema } from 'effect'

export class InvalidInput extends Schema.TaggedError<
  InvalidInput,
  { readonly brand: unique symbol }
>()('InvalidInput', { message: Schema.String }) {}

export class LockParseError extends Schema.TaggedError<
  LockParseError,
  { readonly brand: unique symbol }
>()('LockParseError', { message: Schema.String }) {}

export class TackNotFound extends Schema.TaggedError<
  TackNotFound,
  { readonly brand: unique symbol }
>()('TackNotFound', { message: Schema.String }) {}

export class TackFailed extends Schema.TaggedError<
  TackFailed,
  { readonly brand: unique symbol }
>()('TackFailed', {
  message: Schema.String,
  exitCode: Schema.Int
}) {}
