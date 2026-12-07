// Isolated, authenticated laboratory only. No process-wide env mutation.
import {AsyncLocalStorage} from 'node:async_hooks'
import type {EcoVariant} from './eco-cache'
export const LAB_BRANCH='ae/7-7-sol-6-1-evaluation-eco-abc-lab-2026-12-07'
export const labContext=new AsyncLocalStorage<{variant:EcoVariant}>()
export function labPreview(env:NodeJS.ProcessEnv=process.env){return env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF===LAB_BRANCH}
