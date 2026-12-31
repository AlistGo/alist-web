import assert from "node:assert/strict"
import test from "node:test"
import { pageAfterRefresh } from "./pagination.ts"

test("stays on a page that still has files", () => {
  assert.equal(pageAfterRefresh(2, 10, 60, 50), 2)
})

test("goes to page 1 when the folder is empty", () => {
  assert.equal(pageAfterRefresh(2, 0, 0, 50), 1)
})

test("goes to the last page that is left", () => {
  assert.equal(pageAfterRefresh(4, 0, 100, 50), 2)
})

test("stays on page 1 of an empty folder", () => {
  assert.equal(pageAfterRefresh(1, 0, 0, 50), 1)
})
