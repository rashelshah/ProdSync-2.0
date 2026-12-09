// Lets node:test import the app's TypeScript modules that use the "@/" alias (Node 22 strips types natively).
import { register } from 'node:module'

register('./alias-hooks.mjs', import.meta.url)
