import type { ProjectDepartment, ProjectRequestedRole, UserRole } from '@/types'

export interface DepartmentConfig {
  id: ProjectDepartment
  label: string
  description: string
}

export interface DepartmentRoleConfig {
  id: ProjectRequestedRole
  label: string
  description: string
  accessRole: UserRole
}

export const DEPARTMENT_OPTIONS: DepartmentConfig[] = [
  {
    id: 'production',
    label: 'Production',
    description: 'Project command, scheduling, approvals, and day-to-day unit coordination.',
  },
  {
    id: 'camera',
    label: 'Camera',
    description: 'Camera team operations, shoot execution, and media handling.',
  },
  {
    id: 'art',
    label: 'Art',
    description: 'Set preparation, props, visual continuity, and art execution.',
  },
  {
    id: 'transport',
    label: 'Transport',
    description: 'Fleet movement, dispatching, route planning, and transport control.',
  },
  {
    id: 'post',
    label: 'Post Production',
    description: 'Editing, grading, delivery preparation, and post-production handoff.',
  },
  {
    id: 'wardrobe',
    label: 'Wardrobe',
    description: 'Costume prep, continuity, fittings, and on-set wardrobe support.',
  },
  {
    id: 'actors',
    label: 'Actor & Juniors',
    description: 'Actor scheduling, junior artist coordination, batta tracking, and look continuity.',
  },
]

export const DEPARTMENT_ROLE_OPTIONS: Record<ProjectDepartment, DepartmentRoleConfig[]> = {
  production: [
    {
      id: 'Executive Producer',
      label: 'Executive Producer',
      description: 'Full command access for budgets, approvals, and cross-department visibility.',
      accessRole: 'EP',
    },
    {
      id: 'Line Producer',
      label: 'Line Producer',
      description: 'Operations control across staffing, schedules, and project delivery.',
      accessRole: 'LineProducer',
    },
    {
      id: 'Production Manager',
      label: 'Production Manager',
      description: 'Execution oversight for crew flow, logistics, and daily coordination.',
      accessRole: 'Supervisor',
    },
    {
      id: 'Production Coordinator',
      label: 'Production Coordinator',
      description: 'Coordinate daily production execution and department submissions.',
      accessRole: 'Supervisor',
    },
    {
      id: 'Director',
      label: 'Director',
      description: 'Lead creative direction, screenplay revisions, live scene flow, and shot lists.',
      accessRole: 'HOD',
    },
    {
      id: 'Writer',
      label: 'Writer',
      description: 'Upload screenplay drafts, manage revisions, and sync scene breakdowns.',
      accessRole: 'Supervisor',
    },
    {
      id: '1st AD',
      label: '1st AD',
      description: 'Run floor execution, call timing, and set readiness.',
      accessRole: 'Supervisor',
    },
  ],
  camera: [
    {
      id: 'DOP',
      label: 'DOP',
      description: 'Lead camera direction, visual language, and department decisions.',
      accessRole: 'HOD',
    },
    {
      id: '1st AC',
      label: '1st AC',
      description: 'Support camera execution, lens prep, and technical set operations.',
      accessRole: 'Supervisor',
    },
    {
      id: 'Camera Operator',
      label: 'Camera Operator',
      description: 'Focused crew access for assigned camera tasks and shot execution.',
      accessRole: 'Crew',
    },
  ],
  art: [
    {
      id: 'Art Director',
      label: 'Art Director',
      description: 'Lead the art department, set build priorities, and visual delivery.',
      accessRole: 'HOD',
    },
    {
      id: 'Art Assistant',
      label: 'Art Assistant',
      description: 'Handle assigned props, set support, and department execution work.',
      accessRole: 'Crew',
    },
  ],
  transport: [
    {
      id: 'Transport Captain',
      label: 'Transport Captain',
      description: 'Own dispatch visibility, route planning, and transport team control.',
      accessRole: 'HOD',
    },
    {
      id: 'Driver',
      label: 'Driver',
      description: 'See assigned vehicle movement, trip updates, and field requests only.',
      accessRole: 'Driver',
    },
  ],
  post: [
    {
      id: 'Editor',
      label: 'Editor',
      description: 'Lead post timelines, edit review, and delivery coordination.',
      accessRole: 'HOD',
    },
    {
      id: 'Colorist',
      label: 'Colorist',
      description: 'Focused access for grading tasks, review notes, and delivery work.',
      accessRole: 'Supervisor',
    },
  ],
  wardrobe: [
    {
      id: 'Costume Supervisor',
      label: 'Costume Supervisor',
      description: 'Lead wardrobe continuity, fittings, and department priorities.',
      accessRole: 'HOD',
    },
    {
      id: 'Wardrobe Stylist',
      label: 'Wardrobe Stylist',
      description: 'Handle assigned costume prep, continuity, and on-set wardrobe support.',
      accessRole: 'Crew',
    },
  ],
  actors: [
    {
      id: 'Actor Coordinator',
      label: 'Actor Coordinator',
      description: 'Lead actor scheduling, call sheets, payments, and look continuity decisions.',
      accessRole: 'HOD',
    },
    {
      id: 'Junior Artist Coordinator',
      label: 'Junior Artist Coordinator',
      description: 'Handle daily junior artist supply, supporting actor logistics, and set coordination.',
      accessRole: 'Crew',
    },
  ],
}

export function getRoleOptionsForDepartment(departmentId: ProjectDepartment) {
  return DEPARTMENT_ROLE_OPTIONS[departmentId]
}
