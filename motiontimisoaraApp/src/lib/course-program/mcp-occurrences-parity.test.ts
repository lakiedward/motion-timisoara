import { expect, test } from 'vitest'

import {
  generateOccurrenceSlots as mcpSlots,
  parseRuleForGeneration,
  programToRule,
  ruleToProgram,
} from '../../../../supabase/functions/mcp/lib/occurrences.ts'
import { LOCATION_TYPES } from '../../../../supabase/functions/mcp/lib/constants.ts'
import { locationTypeGroups } from '@/lib/geography/location-types'
import { generateOccurrenceSlots, parseRecurrenceRuleJson } from './occurrences'

const rules = [
  '{"daySchedules":{"2":{"start":"17:00","end":"18:00"},"4":{"start":"17:00","end":"18:30"}}}',
  '{"daySchedules":{"7":{"start":"08:05","end":"09:00"}}}',
  '{"days":[1,3,5],"start":"07:30","end":"08:30"}',
  '{"daySchedules":{"1":{"start":"10:00:00","end":"11:30:00"},"6":{"start":"02:30","end":"03:30"}}}',
]

const clocks = [
  '2026-12-09T12:00:00Z',
  '2027-03-26T22:30:00Z',
  '2027-10-29T23:59:00Z',
  '2027-06-30T21:00:00Z',
]

test('the MCP server generates the same course sessions as the website', () => {
  for (const raw of rules) {
    for (const clock of clocks) {
      const now = new Date(clock)
      const site = generateOccurrenceSlots(parseRecurrenceRuleJson(raw), now)
      const mcp = mcpSlots(parseRuleForGeneration(raw), now)
      expect(mcp.map((s) => [s.startsAt.toISOString(), s.endsAt.toISOString()])).toEqual(
        site.map((s) => [s.startsAt.toISOString(), s.endsAt.toISOString()]),
      )
    }
  }
})

test('the MCP program format round-trips to the stored recurrence rule', () => {
  const rule = programToRule([
    { weekday: 4, start: '17:00', end: '18:00' },
    { weekday: 2, start: '07:00', end: '08:00' },
  ])
  expect(JSON.parse(rule)).toEqual({
    daySchedules: { '2': { start: '07:00', end: '08:00' }, '4': { start: '17:00', end: '18:00' } },
  })
  expect(ruleToProgram(rule)).toEqual([
    { weekday: 2, start: '07:00', end: '08:00' },
    { weekday: 4, start: '17:00', end: '18:00' },
  ])
  expect(() => programToRule([{ weekday: 1, start: '18:00', end: '17:00' }])).toThrow()
  expect(() => programToRule([])).toThrow()
})

test('the MCP server accepts exactly the location types of the website form', () => {
  const site = locationTypeGroups.flatMap((group) => group.options.map((option) => option.value))
  expect([...LOCATION_TYPES].sort()).toEqual([...site].sort())
})
