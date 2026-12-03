import { runMain } from '@effect/platform-node/NodeRuntime'
import { program } from './main.js'

// program reports its own failures through core.setFailed and always succeeds,
// so runMain leaves the exit code that core set.
runMain(program)
