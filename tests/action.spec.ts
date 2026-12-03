import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from '@effect/vitest'

const action = readFileSync(new URL('../action.yml', import.meta.url), 'utf8')
const [, inputsBlock = '', outputsBlock = '', runs = ''] =
  /^inputs:\n([\s\S]*?)^outputs:\n([\s\S]*?)^runs:\n([\s\S]*)$/m.exec(action) ??
  []

const keys = (block: string) =>
  [...block.matchAll(/^ {2}([\w-]+):$/gm)].map(([, name]) => name)

const srcDir = new URL('../src/', import.meta.url)
const readByCode = [
  ...new Set(
    readdirSync(srcDir).flatMap((file) =>
      [
        ...readFileSync(new URL(file, srcDir), 'utf8').matchAll(
          /(?:Config\.\w+|inputList|optional)\('([a-z][a-z-]*)'/g
        )
      ].map(([, name]) => name)
    )
  )
]

describe('action.yml', () => {
  it('uses every declared input in a step', () => {
    for (const name of keys(inputsBlock)) {
      expect(runs).toMatch(new RegExp(`inputs\\.${name}(?![\\w-])`))
    }
  })

  it('passes every input the code reads to the tack step', () => {
    expect(readByCode.length).toBeGreaterThan(0)
    for (const name of readByCode) {
      expect(runs).toContain(
        `INPUT_${name.toUpperCase()}: \${{ inputs.${name} }}`
      )
    }
  })

  it('takes every output from a step that exists', () => {
    const ids = new Set(
      [...runs.matchAll(/^ {6}id: ([\w-]+)$/gm)].map(([, id]) => id)
    )
    const refs = [
      ...outputsBlock.matchAll(/value: \$\{\{ steps\.([\w-]+)\.outputs\./g)
    ].map(([, id]) => id)
    expect(refs).toHaveLength(keys(outputsBlock).length)
    for (const id of refs) expect(ids).toContain(id)
  })
})
