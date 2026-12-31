import assert from "node:assert/strict"
import test from "node:test"
import { traverseFileTree } from "./traverse.ts"

const file = (name) => ({
  isFile: true,
  name,
  file: (resolve) => resolve(new File(["data"], name)),
})

const brokenFile = (name) => ({
  isFile: true,
  name,
  file: (_, reject) => reject(new Error(`cannot read ${name}`)),
})

// Like Chrome, gives the entries of a directory in batches
const directory = (name, ...batches) => ({
  isDirectory: true,
  name,
  createReader: () => {
    const left = [...batches, []]
    return {
      readEntries: (resolve) => setTimeout(() => resolve(left.shift() ?? [])),
    }
  },
})

test("reads all the batches and subfolders", async () => {
  const files = await traverseFileTree(
    directory("a", [file("1"), directory("b", [file("2")])], [file("3")]),
  )
  assert.deepEqual(
    files.map((f) => f.name),
    ["a/1", "a/b/2", "a/3"],
  )
})

for (const [name, broken] of [
  ["file", brokenFile("2")],
  ["file in a subfolder", directory("b", [file("1")], [brokenFile("2")])],
]) {
  test(`rejects for a broken ${name} in the second batch`, async () => {
    await assert.rejects(
      traverseFileTree(directory("a", [file("1")], [broken])),
      /cannot read 2/,
    )
  })
}
