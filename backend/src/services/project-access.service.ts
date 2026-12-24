import { adminClient } from '../config/supabaseClient'
import { resolvePostAccess, type PostAccess } from '../utils/postRoles'
import { getRoleDefinition, resolveProjectRole } from '../utils/projectRoles'

export interface ProjectAccessResult {
  isMember: boolean
  isOwner: boolean
  membershipRole: string | null
  projectRole: string | null
  department: string | null
  post: PostAccess | null
}

export async function getProjectAccess(projectId: string, userId: string): Promise<ProjectAccessResult> {
  const [{ data: membership, error }, { data: project }] = await Promise.all([
    adminClient
      .from('project_members')
      .select('role, post_role, vendor_id')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .maybeSingle(),
    adminClient
      .from('projects')
      .select('owner_id')
      .eq('id', projectId)
      .maybeSingle(),
  ])

  if (error) throw error

  const isOwner = project?.owner_id === userId
  const projectRole = resolveProjectRole(membership?.role, isOwner)
  // Access level and department follow from the role, so a mismatched stored value grants nothing.
  const definition = getRoleDefinition(projectRole)

  return {
    isMember: Boolean(membership),
    isOwner,
    membershipRole: definition?.accessRole ?? null,
    projectRole,
    department: definition?.department ?? null,
    post: resolvePostAccess({ projectRole, postRole: membership?.post_role, vendorId: membership?.vendor_id, isOwner }),
  }
}
