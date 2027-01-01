// Loads the real API with an in-memory stand-in for Supabase, so access rules can be exercised
// without a database or credentials. An access token is simply the user's id.
const path = require('node:path')
const crypto = require('node:crypto')

const SRC = path.join(__dirname, '..', 'src')

function createFakeSupabase(db) {
  const rows = table => (db[table] ??= [])
  let seq = 0

  // db.__unique: { table: row => key } stands in for a unique index.
  function clashes(table, added) {
    const keyOf = db.__unique?.[table]
    if (!keyOf) return false
    const keys = [...rows(table), ...added].map(keyOf).filter(key => key !== null)
    return new Set(keys).size !== keys.length
  }

  // Mirrors the database triggers the API relies on.
  function afterInsert(table, row) {
    if (table === 'projects') {
      rows('project_members').push({ id: crypto.randomUUID(), project_id: row.id, user_id: row.owner_id, role: 'executive_producer', access_role: 'EP', department: 'production', status: 'active', is_owner: true })
    }
  }

  function afterUpdate(table, row) {
    if (table === 'project_join_requests' && row.status === 'approved') {
      rows('project_members').push({ id: crypto.randomUUID(), project_id: row.project_id, user_id: row.user_id, role: row.role_requested, access_role: row.access_role_requested, department: row.department, status: 'active' })
    }
  }

  function query(table) {
    const filters = []
    let write = null
    let one = null
    let page = null
    const sorts = []
    const builder = new Proxy({}, {
      get(_target, name) {
        if (name === 'then') return (resolve, reject) => Promise.resolve().then(run).then(resolve, reject)
        return (...args) => {
          const [column, value] = args
          if (name === 'eq') filters.push(row => row[column] === value)
          else if (name === 'neq') filters.push(row => row[column] !== value)
          else if (name === 'is') filters.push(row => (row[column] ?? null) === value)
          else if (name === 'gt') filters.push(row => row[column] > value)
          else if (name === 'gte') filters.push(row => row[column] >= value)
          else if (name === 'lte') filters.push(row => row[column] <= value)
          else if (name === 'in') filters.push(row => value.includes(row[column]))
          else if (name === 'or') {
            const parts = column.split(',').map(part => part.split('.eq.'))
            if (parts.every(part => part.length === 2)) filters.push(row => parts.some(([key, expected]) => String(row[key]) === expected))
          } else if (name === 'insert' || name === 'update' || name === 'upsert' || name === 'delete') write = { type: name, payload: column }
          else if (name === 'order') sorts.push([column, value?.ascending === false ? -1 : 1])
          else if (name === 'limit') page = [0, column]
          else if (name === 'range') page = [column, value + 1]
          else if (name === 'single' || name === 'maybeSingle') one = name
          return builder
        }
      },
    })

    function run() {
      let result
      if (write?.type === 'insert' || write?.type === 'upsert') {
        result = [].concat(write.payload).map(item => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...(table === 'projects' && { is_archived: false }), seq: ++seq, ...(table === 'post_orders' && { updated_at: `t${seq}` }), ...item }))
        if (write.type === 'insert' && clashes(table, result)) return { data: null, error: { code: '23505', message: 'duplicate key' } }
        rows(table).push(...result)
        result.forEach(row => afterInsert(table, row))
      } else {
        result = rows(table).filter(row => filters.every(filter => filter(row)))
        if (write?.type === 'update') result.forEach(row => { Object.assign(row, write.payload, table === 'post_orders' && { updated_at: `t${++seq}` }); afterUpdate(table, row) })
        if (write?.type === 'delete') db[table] = rows(table).filter(row => !result.includes(row))
      }
      if (sorts.length > 0 && !write) {
        result = [...result].sort((a, b) => {
          for (const [key, direction] of sorts) if (a[key] !== b[key]) return (a[key] > b[key] ? 1 : -1) * direction
          return 0
        })
      }
      // Copies, as from a real database: a later update must not reach into what was read before it.
      if (!write) result = result.map(row => ({ ...row }))
      const count = result.length // of everything that matches, as Postgres counts it, not of this page
      if (page) result = result.slice(...page)
      if (!one) return { data: result, error: null, count }
      const error = one === 'single' && !result[0] ? { code: 'PGRST116', message: 'No rows' } : null
      return { data: result[0] ?? null, error }
    }

    return builder
  }

  return {
    from: query,
    rpc: async (name, args) => {
      // As migration 039 does it, for the one status Post sets.
      if (name === 'set_script_scene_status') {
        const scene = rows('script_scenes').find(row => row.id === args.p_scene_id && row.project_id === args.p_project_id)
        if (!scene) return { data: null, error: { code: 'P0002', message: 'Scene not found.' } }
        Object.assign(scene, { status: args.p_status, wrapped_at: args.p_status === 'wrapped' ? scene.wrapped_at ?? new Date().toISOString() : null })
      }
      return { data: [], error: null }
    },
    // Buckets and files are kept in db.__storage so tests can look at what was stored and how.
    storage: (() => {
      const store = (db.__storage ??= { buckets: {}, files: {} })
      return {
        createBucket: async (name, options = {}) => {
          if (store.buckets[name]) return { data: null, error: { message: 'The resource already exists' } }
          store.buckets[name] = options
          return { data: { name }, error: null }
        },
        getBucket: async () => ({ data: {}, error: null }),
        updateBucket: async (name, options = {}) => {
          if (!store.buckets[name]) return { data: null, error: { message: 'Bucket not found' } }
          store.buckets[name] = { ...store.buckets[name], ...options }
          return { data: { message: 'Successfully updated' }, error: null }
        },
        from: bucket => ({
          upload: async (filePath, body, options) => {
            store.files[`${bucket}/${filePath}`] = { bytes: body.length, contentType: options?.contentType }
            return { data: { path: filePath }, error: null }
          },
          remove: async paths => { paths.forEach(item => delete store.files[`${bucket}/${item}`]); return { data: [], error: null } },
          getPublicUrl: () => ({ data: { publicUrl: '' } }),
          createSignedUrl: async () => ({ data: { signedUrl: '' }, error: null }),
          createSignedUrls: async paths => ({
            data: paths.map(item => (store.files[`${bucket}/${item}`]
              ? { path: item, signedUrl: `https://files.test/${bucket}/${item}?token=short-lived`, error: null }
              : { path: item, signedUrl: null, error: 'Object not found' })),
            error: null,
          }),
        }),
      }
    })(),
    auth: {
      getUser: async token => {
        const user = rows('users').find(row => row.id === token)
        return user
          ? { data: { user: { id: user.id, email: user.email, user_metadata: {}, app_metadata: { provider: 'email' } } }, error: null }
          : { data: { user: null }, error: { message: 'bad token' } }
      },
    },
  }
}

function loadApp(db) {
  // Set before dotenv runs so a local .env can never point this at a real project.
  Object.assign(process.env, {
    JWT_SECRET: 'test', SUPABASE_URL: 'http://localhost:9', SUPABASE_ANON_KEY: 'test', SUPABASE_SERVICE_ROLE_KEY: 'test',
    REDIS_URL: '', MAPBOX_TOKEN: '', MAPBOX_ACCESS_TOKEN: '',
  })
  require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '..', 'tsconfig.json') })

  const client = createFakeSupabase(db)
  const clientPath = path.join(SRC, 'config', 'supabaseClient.ts')
  require.cache[clientPath] = { id: clientPath, filename: clientPath, loaded: true, exports: { adminClient: client, publicClient: client } }

  return require(path.join(SRC, 'app.ts')).createApp()
}

module.exports = { loadApp }
