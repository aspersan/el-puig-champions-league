import { z } from 'zod'

const GROUP_NAME_MESSAGE = 'Expected 1-40 characters'
const GROUP_ID_MESSAGE = 'Expected a positive integer ID'
const DUPLICATE_GROUP_ID_MESSAGE = 'Group IDs must be unique'
const DUPLICATE_TEAM_ID_MESSAGE = 'Team IDs must be unique'
const MAX_GROUP_NAME_LENGTH = 40

function collapseWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

const groupNameSchema = z
  .string()
  .transform(collapseWhitespace)
  .pipe(
    z
      .string()
      .min(1, { message: GROUP_NAME_MESSAGE })
      .max(MAX_GROUP_NAME_LENGTH, { message: GROUP_NAME_MESSAGE }),
  )

const groupIdSchema = z.number().int().min(1, { message: GROUP_ID_MESSAGE })

export const groupCreateSchema = z.strictObject({
  name: groupNameSchema,
})

export const groupUpdateSchema = z.strictObject({
  name: groupNameSchema,
})

export const teamGroupAssignmentSchema = z.strictObject({
  groupId: groupIdSchema.nullable(),
})

const drawAssignmentSchema = z.strictObject({
  groupId: groupIdSchema,
  teamIds: z.array(groupIdSchema),
})

export const drawApplySchema = z
  .strictObject({
    assignments: z.array(drawAssignmentSchema),
  })
  .superRefine((value, context) => {
    const seenGroupIds = new Set<number>()
    const seenTeamIds = new Set<number>()

    value.assignments.forEach((assignment, assignmentIndex) => {
      if (seenGroupIds.has(assignment.groupId)) {
        context.addIssue({
          code: 'custom',
          path: ['assignments', assignmentIndex, 'groupId'],
          message: DUPLICATE_GROUP_ID_MESSAGE,
        })
      } else {
        seenGroupIds.add(assignment.groupId)
      }

      assignment.teamIds.forEach((teamId, teamIndex) => {
        if (seenTeamIds.has(teamId)) {
          context.addIssue({
            code: 'custom',
            path: ['assignments', assignmentIndex, 'teamIds', teamIndex],
            message: DUPLICATE_TEAM_ID_MESSAGE,
          })
        } else {
          seenTeamIds.add(teamId)
        }
      })
    })
  })

export type GroupCreateInput = z.infer<typeof groupCreateSchema>
export type GroupUpdateInput = z.infer<typeof groupUpdateSchema>
export type TeamGroupAssignmentInput = z.infer<
  typeof teamGroupAssignmentSchema
>
export type DrawAssignmentInput = z.infer<typeof drawAssignmentSchema>
export type DrawApplyInput = z.infer<typeof drawApplySchema>
